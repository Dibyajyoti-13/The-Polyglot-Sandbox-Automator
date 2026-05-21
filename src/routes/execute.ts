/**
 * execute.ts (route handler)
 *
 * POST /execute
 *
 * Request body (JSON):
 *   { language: "python" | "nodejs", code: string }
 *
 * Response (JSON):
 *   { language, stdout, stderr, exitCode, durationMs, timedOut }
 *
 * Error responses:
 *   400  — validation failure (bad body, unknown language, code too large)
 *   500  — internal error (Docker unreachable, unexpected throw)
 *
 * No temp files are created — code is piped directly to the runner via stdin.
 */

import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { runInContainer } from "../lib/executor.js";

export const executeRouter = Router();

const MAX_CODE_LENGTH = 65_536;

const ExecuteRequestSchema = z.object({
  language: z.enum(["python", "nodejs"], {
    errorMap: () => ({ message: 'language must be "python" or "nodejs"' }),
  }),
  code: z
    .string({ required_error: "code is required" })
    .min(1, "code must not be empty")
    .max(MAX_CODE_LENGTH, `code must not exceed ${MAX_CODE_LENGTH} characters`),
});

executeRouter.post("/", async (req: Request, res: Response) => {
  const parseResult = ExecuteRequestSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      error: "validation_error",
      details: parseResult.error.errors.map((e) => ({
        field: e.path.join("."),
        message: e.message,
      })),
    });
    return;
  }

  const { language, code } = parseResult.data;
  const uuid = randomUUID();

  try {
    const result = await runInContainer(language, code);
    res.status(200).json({
      language,
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      timedOut: result.exitCode === 124,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "unknown error";
    console.error(`[execute] uuid=${uuid} language=${language} error: ${message}`);
    res.status(500).json({
      error: "execution_error",
      message: "Code execution failed. See server logs for details.",
    });
  }
});
