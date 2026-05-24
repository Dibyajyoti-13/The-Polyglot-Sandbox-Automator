/**
 * execute.ts (route handler)
 *
 * POST /execute
 *
 * Request body (JSON):
 *   { language: "python" | "nodejs", code: string }
 *
 * Response (JSON):
 *   { language, stdout, stderr, exitCode, durationMs, timedOut, cached }
 *
 * Error responses:
 *   400  — validation failure (bad body, unknown language, code too large)
 *   500  — internal error (Docker unreachable, unexpected throw)
 *
 * Caching:
 *   Results are cached in Redis for 5 minutes keyed on sha256(language+code).
 *   Cache hits are served without spinning up any container.
 *   Redis errors are non-fatal and fall through to normal execution.
 *
 * Activity logging:
 *   Every request outcome (success, cache hit, validation error, exec error)
 *   is pushed to activityLog so the SSE /logs/stream endpoint can broadcast
 *   it to connected browser clients in real time.
 */

import { Router, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { runInContainer } from "../lib/executor.js";
import { getCachedResult, setCachedResult } from "../lib/redis.js";
import { activityLog } from "../lib/activityLog.js";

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
    const details = parseResult.error.errors.map((e) => ({
      field: e.path.join("."),
      message: e.message,
    }));

    activityLog.push({
      type: "validate_error",
      message: details.map((d) => d.message).join("; "),
    });

    res.status(400).json({ error: "validation_error", details });
    return;
  }

  const { language, code } = parseResult.data;
  const uuid = randomUUID();

  try {
    // 1. Check cache
    const cached = await getCachedResult(language, code);
    if (cached) {
      activityLog.push({
        type: "cache_hit",
        language,
        exitCode: cached.exitCode,
        durationMs: cached.durationMs,
        timedOut: cached.exitCode === 124,
      });

      res.status(200).json({
        language,
        stdout: cached.stdout,
        stderr: cached.stderr,
        exitCode: cached.exitCode,
        durationMs: cached.durationMs,
        timedOut: cached.exitCode === 124,
        cached: true,
      });
      return;
    }

    // 2. Execute in isolated container
    const result = await runInContainer(language, code);

    // 3. Cache result (non-blocking, non-fatal)
    void setCachedResult(language, code, result);

    activityLog.push({
      type: "execute",
      language,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      timedOut: result.exitCode === 124,
    });

    res.status(200).json({
      language,
      stdout: result.stdout,
      stderr: result.stderr,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      timedOut: result.exitCode === 124,
      cached: false,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "unknown error";
    console.error(`[execute] uuid=${uuid} language=${language} error: ${message}`);

    activityLog.push({
      type: "exec_error",
      language,
      message,
    });

    res.status(500).json({
      error: "execution_error",
      message: "Code execution failed. See server logs for details.",
    });
  }
});
