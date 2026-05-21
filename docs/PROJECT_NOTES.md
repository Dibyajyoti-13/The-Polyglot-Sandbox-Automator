# Project Notes

This file tracks the engineering decisions and validation history for each phase.
It is intentionally more detailed than the README so the project can be resumed
after a shutdown without relying on chat history.

## Phase 0: Environment Recheck

Validated local prerequisites before coding:

- Node.js, npm, TypeScript, Git, Docker, Docker Compose, Bash, and redis-cli exist.
- Docker daemon is reachable when the Docker socket is available.
- Git remote is configured for GitHub.
- The repository initially lacked the required application structure.
- Redis was not running on localhost at the beginning.

Outcome: stopped before coding, then proceeded after approval to bootstrap missing
project files.

## Phase 1: TypeScript API Bootstrap

Branch:

```bash
feature/phase-1-api-bootstrap
```

Commit:

```bash
4fe17f4 feat: bootstrap TypeScript API
```

Implemented:

- Strict TypeScript configuration.
- Express application with `GET /health`.
- Separate `createApp()` and server startup files.
- ESLint flat config.
- Required base folders for scripts and containers.

Architecture notes:

- `src/app.ts` owns Express app construction.
- `src/server.ts` owns process startup and signal handling.
- The app/server split keeps later integration tests simple.

## Phase 2: API Container and Compose Baseline

Branch:

```bash
feature/phase-2-api-container
```

Implemented:

- Multi-stage API Dockerfile.
- Docker Compose stack with API and Redis.
- `.dockerignore`.
- Container hardening for API and Redis.

Security notes:

- API runs as the non-root `node` user.
- Redis runs as the non-root `redis` user.
- API root filesystem is read-only.
- Capabilities are dropped.
- `no-new-privileges` is enabled.
- CPU, memory, and PID limits are configured.

## Phase 3: Python Runner Container

Branch:

```bash
feature/phase-3-python-runner
```

Implemented:

- `containers/python/Dockerfile` based on `python:3.12-alpine`.
- A dedicated non-root `runner` user and group are created.
- `/sandbox` is the working directory.

Validation:

```text
hello from python
uid=100(runner) gid=101(runner) groups=101(runner),101(runner)
runner ["python","/sandbox/main.py"] /sandbox
```

## Phase 4: Node.js Runner Container

Branch:

```bash
feature/phase-4-nodejs-runner
```

Implemented:

- `containers/nodejs/Dockerfile` based on `node:22-alpine`.
- Non-root `runner` user (uid=100, gid=101).
- Default command: `node -` (stdin mode, changed in Phase 5).

Validation:

```text
hello from node
uid=100(runner) gid=101(runner) groups=101(runner),101(runner)
```

## Phase 5: POST /execute Endpoint

Branch:

```bash
feature/phase-5-execute-endpoint
```

Implemented:

- `src/lib/executor.ts`: spawns `docker run -i` and pipes code via stdin.
- `src/routes/execute.ts`: POST /execute with Zod validation.
- `src/app.ts`: route mounting + global error handler.
- Updated runner Dockerfiles to use `python3 -` and `node -` (stdin mode).
- Added `docker-cli` to API Dockerfile for DooD execution.
- Docker Compose: socket mount + group_add gid=0.

Architecture decision — stdin-based execution:

The original design used volume mounts (`-v hostdir:/sandbox:ro`). During
implementation, Docker Desktop on Linux uses a VM-based architecture where
container-side paths cannot be directly mounted into sibling containers via DooD.
Rather than requiring virtiofs path registration, we switched to stdin-based
execution: the API pipes the code string directly to `docker run -i`, and the
runner reads from stdin (`python3 -`, `node -`). This is simpler, more portable,
and requires no host filesystem sharing at all.

Security:
- `--rm`: ephemeral containers
- `--network=none`: no outbound network
- `--read-only`: immutable container filesystem
- `--memory=256m`, `--cpus=0.5`, `--pids-limit=64`: resource limits
- `--cap-drop=ALL`: no Linux capabilities
- `--security-opt no-new-privileges:true`
- 10-second timeout via SIGKILL (exit code 124)
- Output capped at 64 KB per stream

Validated:

```text
POST /execute python: stdout="hello from python\n", exitCode=0, durationMs≈373
POST /execute nodejs: stdout="hello from node\n", exitCode=0, durationMs≈296
POST /execute bash: 400 validation_error
POST /execute empty code: 400 validation_error
POST /execute stderr: captured correctly
```

## Phase 6: Redis Integration

Branch:

```bash
feature/phase-6-redis
```

Implemented:

- `src/lib/redis.ts`: ioredis singleton client.
- GET /health: includes `redis.status` and `redis.latencyMs`.
- POST /execute: checks cache before spawning container.
  - Cache key: `sha256(language + ":" + code)`.
  - TTL: 5 minutes.
  - Response includes `cached: true/false`.
- Graceful shutdown: `closeRedisClient()` on SIGTERM/SIGINT.

Validated:

```text
GET /health: {"status":"ok","redis":{"status":"ok","latencyMs":13}}
POST /execute (miss): cached=false, durationMs≈296
POST /execute (hit):  cached=true, durationMs≈1 (instant Redis lookup)
```

## Phase 7: manage.sh + Integration Tests

Branch:

```bash
feature/phase-7-manage-sh
```

Implemented:

- `scripts/manage.sh`: full lifecycle CLI.
- Fixed `.gitignore`: removed `docs/` exclusion so notes are tracked.
- Updated README.md.

Commands:

```bash
./scripts/manage.sh setup   # verify deps, create dirs, pull images
./scripts/manage.sh build   # build all images tagged with git commit hash
./scripts/manage.sh test    # start stack, run 8 integration tests, stop stack
./scripts/manage.sh logs    # tail logs with ERROR/CRITICAL highlighted in red
./scripts/manage.sh clean   # remove containers, images, volumes, temp files
```

Integration tests (manage.sh test):

1. Python hello world → stdout matches
2. Node.js hello world → stdout matches
3. Python exit code 0
4. Python syntax error → exitCode=1
5. Bad language → 400 validation_error
6. Empty code → 400 validation_error
7. Redis cache hit → cached=True
8. Redis health check → status=ok

Security implementation complete:

- Non-root API container (node user, uid=1000)
- Non-root Redis container (redis user)
- Non-root Python runner (runner user, uid=100)
- Non-root Node.js runner (runner user, uid=100)
- Read-only API filesystem + /tmp tmpfs
- Docker socket access via group_add gid=0 (minimal privilege)
- All runner containers: --network=none, --read-only, --cap-drop=ALL,
  --memory=256m, --cpus=0.5, --pids-limit=64, --no-new-privileges, --rm
- 10-second hard timeout on runner containers
- Stdin-based code delivery (no host path exposure)
- Result cache (Redis) with 5-minute TTL
- No shell interpolation in any command (array args throughout)
