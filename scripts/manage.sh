#!/usr/bin/env bash
# =============================================================================
# manage.sh — Polyglot Sandbox Automator lifecycle CLI
#
# Usage:
#   ./scripts/manage.sh setup   Verify dependencies and create temp dirs
#   ./scripts/manage.sh build   Build all Docker images tagged with git commit
#   ./scripts/manage.sh test    Run integration tests against a live stack
#   ./scripts/manage.sh logs    Tail logs with ERROR/CRITICAL highlighted
#   ./scripts/manage.sh clean   Destroy containers, images, volumes, temp files
#
# Design:
#   - All docker and git args are passed as arrays (no shell string interpolation).
#   - Exit immediately on any error (set -e).
#   - Unbound variables are errors (set -u).
#   - Pipefail: pipeline failures are caught (set -o pipefail).
#   - Colors are only emitted when stdout is a terminal (tty check).
#
# Security:
#   - No eval, no unquoted variable expansions in command positions.
#   - Temp directories are cleaned with rm -rf on an absolute path.
#   - Docker image names are assembled from known safe string components.
# =============================================================================

set -euo pipefail

# ── Paths ─────────────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TMP_DIR="${PROJECT_ROOT}/tmp"

# ── Colors (only when connected to a terminal) ────────────────────────────────
if [ -t 1 ]; then
  RED='\033[0;31m'
  GREEN='\033[0;32m'
  YELLOW='\033[1;33m'
  CYAN='\033[0;36m'
  BOLD='\033[1m'
  RESET='\033[0m'
else
  RED='' GREEN='' YELLOW='' CYAN='' BOLD='' RESET=''
fi

# ── Logging helpers ───────────────────────────────────────────────────────────
info()    { echo -e "${CYAN}[manage]${RESET} $*"; }
success() { echo -e "${GREEN}[manage] ✓${RESET} $*"; }
warn()    { echo -e "${YELLOW}[manage] ⚠${RESET} $*"; }
error()   { echo -e "${RED}[manage] ✗${RESET} $*" >&2; }
die()     { error "$*"; exit 1; }

# ── Git commit tag ────────────────────────────────────────────────────────────
git_tag() {
  git -C "${PROJECT_ROOT}" rev-parse --short HEAD 2>/dev/null || echo "local"
}

# ── Dependency check ──────────────────────────────────────────────────────────
check_deps() {
  local missing=0
  for cmd in docker git node npm curl; do
    if command -v "${cmd}" &>/dev/null; then
      success "${cmd} found: $(${cmd} --version 2>&1 | head -1)"
    else
      error "${cmd} not found"
      missing=1
    fi
  done

  # Verify Docker daemon is reachable
  if docker info &>/dev/null; then
    success "Docker daemon reachable"
  else
    error "Docker daemon not reachable — is Docker running?"
    missing=1
  fi

  # Verify git repo
  if git -C "${PROJECT_ROOT}" rev-parse --git-dir &>/dev/null; then
    success "git repository found (commit: $(git_tag))"
  else
    error "Not a git repository"
    missing=1
  fi

  return "${missing}"
}

# =============================================================================
# COMMANDS
# =============================================================================

cmd_setup() {
  info "=== setup: verifying dependencies ==="
  check_deps || die "Dependency check failed — fix the above errors first."

  info "Creating temp directories..."
  mkdir -p "${TMP_DIR}"
  mkdir -p "${TMP_DIR}/sandbox"
  success "Temp directories ready: ${TMP_DIR}"

  info "Pulling base images..."
  docker pull node:22-alpine -q
  docker pull python:3.12-alpine -q
  docker pull redis:7-alpine -q
  success "Base images pulled."

  success "=== setup complete ==="
}

cmd_build() {
  local tag
  tag="$(git_tag)"
  info "=== build: building all images (tag=${tag}) ==="

  info "Building python runner..."
  docker build \
    -f "${PROJECT_ROOT}/containers/python/Dockerfile" \
    -t "polyglot-python-runner:${tag}" \
    -t "polyglot-python-runner:local" \
    "${PROJECT_ROOT}"
  success "polyglot-python-runner:${tag}"

  info "Building nodejs runner..."
  docker build \
    -f "${PROJECT_ROOT}/containers/nodejs/Dockerfile" \
    -t "polyglot-nodejs-runner:${tag}" \
    -t "polyglot-nodejs-runner:local" \
    "${PROJECT_ROOT}"
  success "polyglot-nodejs-runner:${tag}"

  info "Building API..."
  GIT_COMMIT="${tag}" docker compose \
    -f "${PROJECT_ROOT}/docker-compose.yml" \
    build api
  success "polyglot-sandbox-api:${tag}"

  success "=== build complete (tag=${tag}) ==="
}

cmd_test() {
  local tag
  tag="$(git_tag)"
  info "=== test: running integration tests ==="

  # Ensure runner images exist
  if ! docker image inspect "polyglot-python-runner:local" &>/dev/null; then
    warn "Runner images not found — running build first..."
    cmd_build
  fi

  info "Starting stack..."
  GIT_COMMIT="${tag}" docker compose \
    -f "${PROJECT_ROOT}/docker-compose.yml" \
    up -d

  # Wait for API to be ready
  info "Waiting for API health check..."
  local retries=20
  local api_ready=0
  for i in $(seq 1 "${retries}"); do
    if curl -fsS http://127.0.0.1:3000/health &>/dev/null; then
      api_ready=1
      break
    fi
    sleep 1
  done

  if [ "${api_ready}" -eq 0 ]; then
    error "API did not become healthy after ${retries}s"
    docker compose -f "${PROJECT_ROOT}/docker-compose.yml" logs api
    docker compose -f "${PROJECT_ROOT}/docker-compose.yml" down
    exit 1
  fi
  success "API is healthy"

  local pass=0
  local fail=0

  run_test() {
    local name="$1"
    local payload="$2"
    local expected_field="$3"
    local expected_value="$4"

    local response
    response=$(curl -s --max-time 20 \
      -X POST http://127.0.0.1:3000/execute \
      -H "Content-Type: application/json" \
      -d "${payload}")

    local actual
    actual=$(echo "${response}" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('${expected_field}','MISSING'))" 2>/dev/null || echo "PARSE_ERROR")

    if [ "${actual}" = "${expected_value}" ]; then
      success "PASS: ${name}"
      pass=$((pass + 1))
    else
      error "FAIL: ${name}"
      error "  Expected ${expected_field}='${expected_value}', got '${actual}'"
      error "  Response: ${response}"
      fail=$((fail + 1))
    fi
  }

  # ── Integration tests ──────────────────────────────────────────────────────
  info "Running tests..."

  # Python hello world
  run_test "Python hello world" \
    '{"language":"python","code":"print(\"hello from python\")"}' \
    "stdout" "hello from python"

  # Node.js hello world
  run_test "Node.js hello world" \
    '{"language":"nodejs","code":"console.log(\"hello from node\");"}' \
    "stdout" "hello from node"

  # Python exit code 0
  run_test "Python exitCode=0" \
    '{"language":"python","code":"x=1+1"}' \
    "exitCode" "0"

  # Python runtime error — exitCode non-zero
  run_test "Python syntax error → exitCode!=0" \
    '{"language":"python","code":"this is not valid python!!!"}' \
    "exitCode" "1"

  # Validation — bad language
  run_test "Bad language → 400" \
    '{"language":"bash","code":"ls"}' \
    "error" "validation_error"

  # Validation — empty code
  run_test "Empty code → 400" \
    '{"language":"python","code":""}' \
    "error" "validation_error"

  # Redis cache — second identical call should be cached
  curl -s --max-time 20 -X POST http://127.0.0.1:3000/execute \
    -H "Content-Type: application/json" \
    -d '{"language":"nodejs","code":"console.log(\"cache check\");"}' &>/dev/null
  run_test "Redis cache hit" \
    '{"language":"nodejs","code":"console.log(\"cache check\");"}' \
    "cached" "True"

  # Health check includes redis
  local health_redis
  health_redis=$(curl -fsS http://127.0.0.1:3000/health | \
    python3 -c "import sys,json; d=json.load(sys.stdin); print(d['redis']['status'])" 2>/dev/null || echo "error")
  if [ "${health_redis}" = "ok" ]; then
    success "PASS: Redis health check"
    pass=$((pass + 1))
  else
    error "FAIL: Redis health check (got: ${health_redis})"
    fail=$((fail + 1))
  fi

  # ── Teardown ───────────────────────────────────────────────────────────────
  info "Stopping stack..."
  docker compose -f "${PROJECT_ROOT}/docker-compose.yml" down

  # ── Summary ────────────────────────────────────────────────────────────────
  echo ""
  echo -e "${BOLD}Test Results: ${GREEN}${pass} passed${RESET} ${BOLD}/ ${RED}${fail} failed${RESET}"
  if [ "${fail}" -gt 0 ]; then
    die "Integration tests failed"
  fi
  success "=== test complete: all tests passed ==="
}

cmd_logs() {
  info "=== logs: tailing stack logs (Ctrl+C to stop) ==="
  info "ERROR and CRITICAL lines will appear in red."
  docker compose \
    -f "${PROJECT_ROOT}/docker-compose.yml" \
    logs -f | \
    sed \
      -e "s/.*ERROR.*/${RED}&${RESET}/" \
      -e "s/.*CRITICAL.*/${RED}&${RESET}/" \
      -e "s/.*error.*/${RED}&${RESET}/"
}

cmd_clean() {
  info "=== clean: removing containers, images, volumes, temp files ==="

  info "Stopping and removing containers..."
  docker compose \
    -f "${PROJECT_ROOT}/docker-compose.yml" \
    down --volumes --remove-orphans 2>/dev/null || true

  info "Removing runner and API images..."
  docker rmi polyglot-python-runner:local 2>/dev/null || true
  docker rmi polyglot-nodejs-runner:local 2>/dev/null || true
  docker rmi "polyglot-sandbox-api:local" 2>/dev/null || true

  # Remove git-tagged images if present
  local tag
  tag="$(git_tag)"
  docker rmi "polyglot-python-runner:${tag}" 2>/dev/null || true
  docker rmi "polyglot-nodejs-runner:${tag}" 2>/dev/null || true
  docker rmi "polyglot-sandbox-api:${tag}" 2>/dev/null || true

  info "Removing dangling images..."
  docker image prune -f 2>/dev/null || true

  info "Removing temp files..."
  if [ -d "${TMP_DIR}" ]; then
    # Use find to be explicit — no glob expansion risk
    find "${TMP_DIR}" -mindepth 1 -maxdepth 1 \
      ! -name '.gitkeep' \
      -exec rm -rf {} + 2>/dev/null || true
  fi
  success "Temp files cleaned."

  success "=== clean complete ==="
}

# =============================================================================
# ENTRY POINT
# =============================================================================

COMMAND="${1:-help}"

case "${COMMAND}" in
  setup)  cmd_setup  ;;
  build)  cmd_build  ;;
  test)   cmd_test   ;;
  logs)   cmd_logs   ;;
  clean)  cmd_clean  ;;
  help|--help|-h)
    echo ""
    echo -e "${BOLD}Polyglot Sandbox Automator — manage.sh${RESET}"
    echo ""
    echo "Usage: ./scripts/manage.sh <command>"
    echo ""
    echo "Commands:"
    echo "  setup   Verify dependencies, create temp dirs, pull base images"
    echo "  build   Build all Docker images tagged with current git commit hash"
    echo "  test    Start stack, run integration tests, stop stack"
    echo "  logs    Tail stack logs (ERROR/CRITICAL highlighted in red)"
    echo "  clean   Remove containers, images, volumes, and temp files"
    echo ""
    ;;
  *)
    die "Unknown command: ${COMMAND}. Run './scripts/manage.sh help' for usage."
    ;;
esac
