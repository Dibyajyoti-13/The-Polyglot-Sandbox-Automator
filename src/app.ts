import express, { type Request, type Response, type NextFunction } from "express";
import { executeRouter } from "./routes/execute.js";
import { uiRouter } from "./routes/ui.js";
import { logsRouter } from "./routes/logs.js";
import { redisHealthCheck, closeRedisClient } from "./lib/redis.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  // ── Web UI (served at root, additive — does not affect API routes) ────────
  app.use("/", uiRouter);

  // ── Health check ──────────────────────────────────────────────────────────
  app.get("/health", async (_request: Request, response: Response) => {
    const redis = await redisHealthCheck();
    response.status(200).json({
      status: "ok",
      service: "polyglot-sandbox-api",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      redis,
    });
  });

  // ── Core execution endpoint ───────────────────────────────────────────────
  app.use("/execute", executeRouter);

  // ── Live activity log (Server-Sent Events) ────────────────────────────────
  app.use("/logs", logsRouter);

  // ── 404 handler ───────────────────────────────────────────────────────────
  app.use((_request: Request, response: Response) => {
    response.status(404).json({
      error: "not_found",
      message: "Route not found",
    });
  });

  // ── Global error handler ──────────────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : "unknown error";
    console.error("[global-error]", message);
    res.status(500).json({
      error: "internal_error",
      message: "An unexpected error occurred.",
    });
  });

  return app;
}

export { closeRedisClient };
