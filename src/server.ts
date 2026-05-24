import { createApp, closeRedisClient } from "./app.js";

const port = Number.parseInt(process.env["PORT"] ?? "3000", 10);

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error(`Invalid PORT value: ${process.env["PORT"]}`);
}

const app = createApp();

const server = app.listen(port, () => {
  console.log(`polyglot-sandbox-api listening on port ${port}`);
});

function shutdown(signal: NodeJS.Signals) {
  console.log(`received ${signal}; shutting down`);
  server.close(async (error) => {
    if (error) {
      console.error("failed to close HTTP server", error);
      process.exitCode = 1;
    }
    await closeRedisClient();
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
