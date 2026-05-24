# The Polyglot Sandbox Automator

A local-first, containerized code-execution backend with a built-in web interface.
Accepts Python or Node.js code, runs it in an ephemeral Docker container, and returns
stdout/stderr/exitCode. Results are cached in Redis.

## Status: Production-Quality MVP ✓

| Phase | Description | Status |
|---|---|---|
| 1 | TypeScript REST API bootstrap (`GET /health`) | ✅ |
| 2 | Dockerized API + Redis Compose baseline | ✅ |
| 3 | Python runner container | ✅ |
| 4 | Node.js runner container | ✅ |
| 5 | `POST /execute` endpoint (stdin-based execution) | ✅ |
| 6 | Redis result cache + health check | ✅ |
| 7 | `scripts/manage.sh` lifecycle CLI + integration tests | ✅ |
| 8 | Web interface (`GET /`) | ✅ |

---

## Quick Start

```bash
# 1. Verify prerequisites
./scripts/manage.sh setup

# 2. Build all images
./scripts/manage.sh build

# 3. Run integration tests (8/8 must pass)
./scripts/manage.sh test

# 4. Start and use
docker compose up -d

# Web UI
open http://localhost:3000

# CLI / curl
curl -X POST http://localhost:3000/execute \
  -H "Content-Type: application/json" \
  -d '{"language":"python","code":"print(\"hello\")"}'
```

---

## API

### GET /

Returns the web interface (self-contained HTML page). Open in any browser.

### GET /health

```json
{
  "status": "ok",
  "service": "polyglot-sandbox-api",
  "uptimeSeconds": 42,
  "timestamp": "2026-05-23T08:00:00.000Z",
  "redis": { "status": "ok", "latencyMs": 8 }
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

**Limits:** code max 64 KB · output cap 64 KB per stream · timeout 10s

---

## manage.sh

```text
./scripts/manage.sh setup    Verify deps, create dirs, pull base images
./scripts/manage.sh build    Build all images tagged with git commit hash
./scripts/manage.sh test     Start stack, run 8 integration tests, stop stack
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
  routes/
    execute.ts        POST /execute handler
    ui.ts             GET / web interface
scripts/
  manage.sh           Lifecycle automation CLI
containers/
  api/Dockerfile      Multi-stage API image (non-root, read-only FS)
  python/Dockerfile   Python runner (non-root runner user, python3 -)
  nodejs/Dockerfile   Node.js runner (non-root runner user, node -)
docker-compose.yml    API + Redis orchestration
tmp/                  Runtime temp directory (.gitkeep tracked, contents ignored)
```

---

## Security Model

| Control | Implementation |
|---|---|
| Non-root containers | API: `node`; Redis: `redis`; Runners: `runner` (uid=100) |
| Read-only API filesystem | `read_only: true` + `/tmp` tmpfs |
| Dropped capabilities | `cap_drop: ALL` on all services |
| No privilege escalation | `no-new-privileges: true` on all services |
| Runner memory limit | `--memory=256m` |
| Runner CPU limit | `--cpus=0.5` |
| Runner PID limit | `--pids-limit=64` (fork bomb prevention) |
| Network isolation | `--network=none` on runner containers |
| Ephemeral runners | `--rm` — deleted immediately on exit |
| No code on disk | Stdin-based — code never touches host filesystem |
| Output cap | 64 KB per stream (stdout + stderr) |
| Hard timeout | SIGKILL at 10s, exit code 124 |
| Result caching | sha256-keyed Redis cache, 5-minute TTL |
| No shell injection | All subprocess args as string arrays |

---

## Local Development

```bash
npm install
npm run dev          # tsx watch mode (hot reload)
npm run lint         # ESLint
npm run typecheck    # tsc --noEmit
npm run build        # compile to dist/
```
