/**
 * activityLog.ts
 *
 * In-memory activity log for API events.
 *
 * Emits events for:
 *  - successful code executions (language, exitCode, durationMs, cached)
 *  - validation errors (bad language, empty code, etc.)
 *  - execution errors (Docker unreachable, timeout)
 *
 * The SSE route (/logs/stream) subscribes to this emitter and pushes
 * events to connected browser clients. No persistence — events are
 * lost on restart. Buffer is capped at MAX_BUFFER entries.
 */

import { EventEmitter } from "node:events";

export type ActivityEventType =
  | "execute"
  | "cache_hit"
  | "validate_error"
  | "exec_error"
  | "connected";

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  language?: string;
  exitCode?: number;
  durationMs?: number;
  timedOut?: boolean;
  message?: string;
  timestamp: string;
}

const MAX_BUFFER = 150;
let seq = 0;

class ActivityLog extends EventEmitter {
  private buffer: ActivityEvent[] = [];

  push(partial: Omit<ActivityEvent, "id" | "timestamp">): void {
    const event: ActivityEvent = {
      id: String(++seq),
      timestamp: new Date().toISOString(),
      ...partial,
    };
    this.buffer.push(event);
    if (this.buffer.length > MAX_BUFFER) this.buffer.shift();
    this.emit("event", event);
  }

  /** Returns a snapshot of recent events (for initial SSE replay). */
  recent(): ActivityEvent[] {
    return [...this.buffer];
  }
}

export const activityLog = new ActivityLog();
// Increase max listeners — multiple SSE clients can connect simultaneously
activityLog.setMaxListeners(50);
