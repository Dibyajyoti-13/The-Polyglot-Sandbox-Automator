# The Polyglot Sandbox Automator

A local-first, containerized code-execution backend inspired by simplified
LeetCode/Replit runner infrastructure.

## Status: Production-Quality MVP ✓

All phases complete:

| Phase | Description | Status |
|---|---|---|
| 0 | Environment and repository validation | ✅ |
| 1 | TypeScript REST API bootstrap (`GET /health`) | ✅ |
| 2 | Dockerized API + Redis Compose baseline | ✅ |
| 3 | Python runner container | ✅ |
| 4 | Node.js runner container | ✅ |
| 5 | `POST /execute` endpoint (stdin-based execution) | ✅ |
| 6 | Redis result cache + health check | ✅ |
| 7 | `scripts/manage.sh` lifecycle CLI + integration tests | ✅ |

---

## Quick Start

```bash
# 1. Verify prerequisites
./scripts/manage.sh setup

# 2. Build all images
./scripts/manage.sh build

# 3. Run integration tests
./scripts/manage.sh test

# 4. (Optional) Start and use manually
docker compose up -d
curl http://127.0.0.1:3000/health
```

---

## API

### GET /health

```bash
curl http://127.0.0.1:3000/health
```

```json
{
  "status": "ok",
  "service": "polyglot-sandbox-api",
  "uptimeSeconds": 42,
  "timestamp": "2026-05-21T16:00:00.000Z",
  "redis": { "status": "ok", "latencyMs": 13 }
}
```

### POST /execute

```bash
curl -X POST http://127.0.0.1:3000/execute \
  -H "Content-Type: application/json" \
  -d '{"language":"python","code":"print(\"hello from python\")"}'
```

```json
{
  "language": "python",
  "stdout": "hello from python\n",
  "stderr": "",
  "exitCode": 0,
  "durationMs": 296,
  "timedOut": false,
  "cached": false
}
```

**Supported languages:** `python`, `nodejs`

**Limits:** Code max 64 KB · Output max 64 KB per stream · Timeout 10s

---

## manage.sh

```text
./scripts/manage.sh setup    Verify deps, create dirs, pull base images
./scripts/manage.sh build    Build all images tagged with git commit hash
./scripts/manage.sh test     Start stack, run integration tests, stop stack
./scripts/manage.sh logs     Tail logs (ERROR/CRITICAL highlighted in red)
./scripts/manage.sh clean    Remove containers, images, volumes, temp files
```

---

## Repository Structure

```text
src/
  app.ts              Express app factory
  server.ts           Process startup and signal handling
  lib/
    executor.ts       Docker runner orchestration (stdin-based)
    redis.ts          Redis client singleton + cache helpers
    tempfile.ts       Temp file lifecycle utilities
  routes/
    execute.ts        POST /execute route handler
scripts/
  manage.sh           Lifecycle automation CLI
containers/
  api/Dockerfile      Multi-stage API image (non-root, read-only FS)
  python/Dockerfile   Python runner (non-root runner user, python3 -)
  nodejs/Dockerfile   Node.js runner (non-root runner user, node -)
docker-compose.yml    API + Redis orchestration
docs/
  PROJECT_NOTES.md    Detailed per-phase engineering notes
```

---

## Security Model

| Control | Implementation |
|---|---|
| Non-root containers | API: `node` user; Redis: `redis` user; Runners: `runner` user |
| Read-only API filesystem | `read_only: true` + `/tmp` tmpfs in Compose |
| Dropped capabilities | `cap_drop: ALL` on all services |
| No privilege escalation | `no-new-privileges: true` on all services |
| Resource limits | `--memory=256m --cpus=0.5 --pids-limit=64` on runners |
| Network isolation | `--network=none` on runner containers |
| Ephemeral runners | `--rm` — containers removed immediately after execution |
| No code on disk | Stdin-based execution — code never touches host filesystem |
| Output limits | 64 KB cap on stdout and stderr |
| Timeout enforcement | SIGKILL after 10s, exit code 124 |
| Result caching | sha256-keyed Redis cache with 5-minute TTL |
| No shell interpolation | All subprocess args passed as arrays |

---

## Local Development

```bash
npm install
npm run dev          # tsx watch mode
npm test             # lint + typecheck
npm run build        # compile to dist/
```
