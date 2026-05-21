/**
 * executor.ts
 *
 * Spawns ephemeral Docker runner containers and pipes user code via stdin.
 *
 * Architecture — stdin-based execution (no volume mounts):
 *  The API spawns `docker run -i ...` and writes the code string to the
 *  child process's stdin pipe, then closes it. The runner container reads
 *  from stdin (python3 -, node -) and executes.
 *
 *  Benefits over the volume-mount approach:
 *  - No host path sharing required → works on Docker Desktop, CI, any host.
 *  - No temp files on the host filesystem.
 *  - Simpler cleanup — nothing to rm after execution.
 *  - Code never touches the host disk at all.
 *
 * Security:
 *  - spawn() with shell:false and a string[] args array. Zero shell interpolation.
 *  - Containers are launched ephemeral (--rm), network-disabled, read-only
 *    filesystem, capped memory/CPU/PIDs, all capabilities dropped.
 *  - Hard 10-second timeout via SIGKILL.
 *  - stdout and stderr capped at 64 KB each.
 *
 * Failure modes:
 *  - Docker not found / socket not accessible → spawn emits "error" event.
 *  - Code hangs → SIGKILL at TIMEOUT_MS, exitCode returned as 124.
 *  - Code crashes → non-zero exitCode, stderr captured.
 *  - Output overflow → truncated at MAX_OUTPUT_BYTES silently.
 */

import { spawn } from "node:child_process";

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

const TIMEOUT_MS = 10_000;
const MAX_OUTPUT_BYTES = 64 * 1024; // 64 KB

const IMAGES: Record<string, string> = {
  python: process.env["PYTHON_IMAGE"] ?? "polyglot-python-runner:local",
  nodejs: process.env["NODEJS_IMAGE"] ?? "polyglot-nodejs-runner:local",
};

/**
 * Executes user code in an isolated Docker container via stdin.
 *
 * @param language - "python" | "nodejs"
 * @param code     - Source code string to execute
 */
export async function runInContainer(
  language: string,
  code: string,
): Promise<ExecutionResult> {
  const image = IMAGES[language];
  if (!image) {
    throw new Error(`Unsupported language: ${language}`);
  }

  // All security flags — no volume mount needed
  const dockerArgs = [
    "run",
    "--rm",
    "--interactive",          // connect stdin
    "--network=none",
    "--read-only",
    "--tmpfs", "/tmp:size=32m,mode=1777",
    "--memory=256m",
    "--cpus=0.5",
    "--pids-limit=64",
    "--cap-drop=ALL",
    "--security-opt", "no-new-privileges:true",
    image,
  ];

  const startMs = Date.now();

  return new Promise<ExecutionResult>((resolve, reject) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;

    const child = spawn("docker", dockerArgs, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to spawn docker: ${err.message}`));
    });

    // Write code to stdin and close — runner reads until EOF
    child.stdin.write(code, "utf8", () => {
      child.stdin.end();
    });

    child.stdout.on("data", (chunk: Buffer) => {
      const remaining = MAX_OUTPUT_BYTES - stdoutBytes;
      if (remaining <= 0) return;
      const slice = chunk.subarray(0, remaining);
      stdoutChunks.push(slice);
      stdoutBytes += slice.length;
    });

    child.stderr.on("data", (chunk: Buffer) => {
      const remaining = MAX_OUTPUT_BYTES - stderrBytes;
      if (remaining <= 0) return;
      const slice = chunk.subarray(0, remaining);
      stderrChunks.push(slice);
      stderrBytes += slice.length;
    });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, TIMEOUT_MS);

    child.on("close", (code) => {
      clearTimeout(timer);
      const durationMs = Date.now() - startMs;
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      const exitCode = timedOut ? 124 : (code ?? 1);
      resolve({ stdout, stderr, exitCode, durationMs });
    });
  });
}
