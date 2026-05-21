/**
 * tempfile.ts
 *
 * Manages ephemeral temp directories for runner code files.
 *
 * Security design:
 *  - Each execution gets a UUID-keyed directory under tmp/ so names are
 *    unpredictable and cannot be guessed or collided.
 *  - cleanup() uses rm -rf via fs.rm with { recursive, force } — no shell
 *    interpolation, no string concatenation into commands.
 *  - The caller is responsible for calling cleanup() in a finally block so
 *    files are removed even when execution throws or times out.
 *
 * Operational notes:
 *  - tmp/ is in .gitignore and .dockerignore; it is only used at runtime.
 *  - When the API runs inside Docker with a read-only rootfs, the /tmp tmpfs
 *    is used instead. The TMP_BASE env var controls the root.
 */

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Resolve project root: src/lib/tempfile.ts → ../../ → project root
const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));

// Allow override via environment for container contexts (API uses /tmp tmpfs)
const TMP_BASE = process.env["TMP_DIR"] ?? join(PROJECT_ROOT, "tmp");

export interface TempContext {
  dir: string;
  codePath: string;
}

const EXTENSIONS: Record<string, string> = {
  python: "py",
  nodejs: "js",
};

/**
 * Creates a temp directory and writes the user's code into it.
 * Returns the absolute directory path and the absolute code file path.
 *
 * @param uuid     - Unique identifier for this execution (crypto.randomUUID())
 * @param language - Runner language key ("python" | "nodejs")
 * @param code     - User-provided source code string
 */
export async function createTempContext(
  uuid: string,
  language: string,
  code: string,
): Promise<TempContext> {
  const ext = EXTENSIONS[language];
  if (!ext) {
    throw new Error(`Unsupported language: ${language}`);
  }

  const dir = join(TMP_BASE, uuid);
  const filename = `main.${ext}`;
  const codePath = join(dir, filename);

  await mkdir(dir, { recursive: true });
  // writeFile with no shell involvement — pure Node.js fs call
  await writeFile(codePath, code, { encoding: "utf8", mode: 0o644 });

  return { dir, codePath };
}

/**
 * Removes the temp directory for a given execution UUID.
 * Safe to call even if the directory was never created (force: true).
 *
 * @param uuid - The UUID used in createTempContext
 */
export async function cleanTempContext(uuid: string): Promise<void> {
  const dir = join(TMP_BASE, uuid);
  // rm with recursive+force: no shell, no glob expansion
  await rm(dir, { recursive: true, force: true });
}
