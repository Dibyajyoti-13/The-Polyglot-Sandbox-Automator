import express, { type Request, type Response } from "express";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.get("/health", (_request: Request, response: Response) => {
    response.status(200).json({
      status: "ok",
      service: "polyglot-sandbox-api",
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use((_request: Request, response: Response) => {
    response.status(404).json({
      error: "not_found",
      message: "Route not found",
    });
  });

  return app;
}
