# The Polyglot Sandbox Automator

A local-first, containerized code-execution backend inspired by simplified
LeetCode/Replit runner infrastructure.

The platform is being built in small, stable engineering phases. Each phase
produces a working checkpoint, includes validation, is committed on a feature
branch, and then stops.

## Current Status

Completed phases:

- Phase 0: environment and repository validation
- Phase 1: TypeScript REST API bootstrap with `GET /health`
- Phase 2: Dockerized API and Redis Compose baseline
- Phase 3: Python runner container prototype

Detailed phase notes are maintained in [docs/PROJECT_NOTES.md](docs/PROJECT_NOTES.md).

## Repository Structure

```text
src/                  TypeScript API source
scripts/              Automation CLI location, implemented in a later phase
containers/
  api/                API Dockerfile
  python/             Python runner Dockerfile
  nodejs/             Node.js runner Dockerfile, implemented in a later phase
docs/                 Detailed local engineering notes
tmp/                  Local scratch space for runner validation
docker-compose.yml    API and Redis local orchestration
```

## Local API Development

Install dependencies:

```bash
npm install
```

Run validation:

```bash
npm test
npm run build
```

Start the API locally:

```bash
npm run dev
```

Health check:

```bash
curl -fsS http://127.0.0.1:3000/health
```

## Docker Compose Baseline

Build and start API plus Redis:

```bash
docker compose build api
docker compose up -d
```

Validate:

```bash
curl -fsS http://127.0.0.1:3000/health
redis-cli ping
```

Stop:

```bash
docker compose down
```

## Python Runner Prototype

Build the Python runner image:

```bash
docker build -f containers/python/Dockerfile -t polyglot-python-runner:local .
```

Create a sample file:

```bash
mkdir -p tmp/python-sample
printf 'print("hello from python")\n' > tmp/python-sample/main.py
```

Run the sample in an isolated ephemeral container:

```bash
docker run --rm \
  --memory=256m \
  --cpus=0.5 \
  --network=none \
  --security-opt no-new-privileges:true \
  --cap-drop ALL \
  --pids-limit 64 \
  --read-only \
  --tmpfs /tmp:size=64m,mode=1777 \
  -v "$PWD/tmp/python-sample:/sandbox:ro" \
  polyglot-python-runner:local
```

Expected output:

```text
hello from python
```

## Security Model In Progress

Already demonstrated:

- Non-root API container
- Non-root Redis container
- Non-root Python runner container
- Read-only API root filesystem
- Dropped Linux capabilities
- `no-new-privileges`
- CPU and memory limits
- Ephemeral runner execution with `--rm`
- Network-disabled Python runner prototype

Still planned:

- API-owned `/execute` endpoint
- Docker execution orchestration from TypeScript
- Node.js runner
- Temp-file lifecycle cleanup
- Redis-backed cache/rate-limit readiness
- `scripts/manage.sh`
- End-to-end integration tests
