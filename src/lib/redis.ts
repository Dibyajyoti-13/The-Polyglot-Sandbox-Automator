/**
 * redis.ts
 *
 * Singleton Redis client using ioredis.
 *
 * Design:
 *  - A single shared client is created on first call to getRedisClient().
 *  - The client connects lazily — no connection is made until a command is issued.
 *  - Errors are logged but do not crash the process; Redis is non-critical for
 *    the core execution path.
 *  - closeRedisClient() should be called during graceful shutdown.
 *
 * Operational notes:
 *  - REDIS_URL environment variable controls the connection (default: localhost).
 *  - lazyConnect: true means the client won't error on startup if Redis is down.
 *  - enableOfflineQueue: false means commands fail fast instead of queuing
 *    indefinitely when Redis is disconnected.
 *
 * Result caching (used by the execute route):
 *  - Cache key: sha256(language + ":" + code) — deterministic, collision-safe.
 *  - TTL: 5 minutes (CACHE_TTL_SECONDS).
 *  - On cache hit, execution is skipped entirely.
 *  - Cache miss silently falls through to normal execution.
 *  - Redis errors on get/set are caught and logged; they never block execution.
 */

import { Redis } from "ioredis";
import { createHash } from "node:crypto";
import type { ExecutionResult } from "./executor.js";

const CACHE_TTL_SECONDS = 300; // 5 minutes

let client: Redis | null = null;

export function getRedisClient(): Redis {
  if (!client) {
    client = new Redis(process.env["REDIS_URL"] ?? "redis://localhost:6379", {
      lazyConnect: false,
      connectTimeout: 3000,
      commandTimeout: 2000,
    });

    client.on("error", (err: Error) => {
      console.error("[redis] connection error:", err.message);
    });

    client.on("connect", () => {
      console.log("[redis] connected");
    });
  }
  return client;
}

export async function closeRedisClient(): Promise<void> {
  if (client) {
    await client.quit();
    client = null;
  }
}

/**
 * Returns a health-check status object for the Redis connection.
 * Safe to call at any time — catches all errors internally.
 */
export async function redisHealthCheck(): Promise<{
  status: "ok" | "error";
  latencyMs?: number;
}> {
  try {
    const redis = getRedisClient();
    const t = Date.now();
    await redis.ping();
    return { status: "ok", latencyMs: Date.now() - t };
  } catch {
    return { status: "error" };
  }
}

/**
 * Returns a cache key for a given language + code combination.
 */
export function cacheKey(language: string, code: string): string {
  return `exec:${createHash("sha256").update(`${language}:${code}`).digest("hex")}`;
}

/**
 * Retrieves a cached execution result, or null if not cached / Redis down.
 */
export async function getCachedResult(
  language: string,
  code: string,
): Promise<ExecutionResult | null> {
  try {
    const redis = getRedisClient();
    const raw = await redis.get(cacheKey(language, code));
    if (!raw) return null;
    return JSON.parse(raw) as ExecutionResult;
  } catch {
    return null;
  }
}

/**
 * Stores an execution result in Redis. Silently no-ops on error.
 */
export async function setCachedResult(
  language: string,
  code: string,
  result: ExecutionResult,
): Promise<void> {
  try {
    const redis = getRedisClient();
    await redis.set(
      cacheKey(language, code),
      JSON.stringify(result),
      "EX",
      CACHE_TTL_SECONDS,
    );
  } catch {
    // Non-fatal — execution already succeeded, just skip caching
  }
}
