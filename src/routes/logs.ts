/**
 * logs.ts
 *
 * GET /logs/stream — Server-Sent Events endpoint.
 *
 * Browser clients connect with:
 *   const es = new EventSource('/logs/stream');
 *   es.onmessage = e => { const event = JSON.parse(e.data); ... };
 *
 * On connect:
 *  1. Sends the last N events from the ring buffer (replay)
 *  2. Sends a "connected" event so the client knows the stream is live
 *  3. Forwards all future activityLog events in real time
 *  4. Sends a heartbeat comment every 20s to keep proxies alive
 *
 * On client disconnect: cleans up listener and timer.
 *
 * Security: no user-controlled data is reflected in SSE metadata;
 * event payloads are JSON-serialized ActivityEvent objects.
 */

import { Router, type Request, type Response } from "express";
import { activityLog } from "../lib/activityLog.js";

export const logsRouter = Router();

logsRouter.get("/stream", (req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  // Disable buffering in nginx / reverse proxies
  res.setHeader("X-Accel-Buffering", "no");

  const send = (data: unknown) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  // Replay recent history so the log panel isn't empty on connect
  for (const event of activityLog.recent()) {
    send(event);
  }

  // Signal live connection to the client
  send({ id: "0", type: "connected", timestamp: new Date().toISOString() });

  // Forward future events
  const onEvent = (event: unknown) => send(event);
  activityLog.on("event", onEvent);

  // Heartbeat — SSE comment lines (": ...") are ignored by the browser
  // but prevent idle connection timeouts in load balancers / proxies
  const heartbeat = setInterval(() => {
    res.write(": heartbeat\n\n");
  }, 20_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    activityLog.off("event", onEvent);
  });
});
