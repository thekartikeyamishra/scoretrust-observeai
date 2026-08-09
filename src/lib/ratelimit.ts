/**
 * Rate limiting.
 *
 * A fixed-window counter held in process memory. Enough to blunt credential
 * stuffing against the login route and to stop a misconfigured webhook sender
 * from flooding ingestion on a single-instance deployment.
 *
 * Behind a load balancer this becomes per-instance rather than global. The
 * interface is deliberately narrow so a shared store can replace it without
 * touching call sites.
 */

interface Window {
  count: number;
  resetAt: number;
}

const windows = new Map<string, Window>();
const MAX_TRACKED_KEYS = 10_000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const existing = windows.get(key);

  if (!existing || existing.resetAt <= now) {
    // Bound memory: if the map has grown large, drop expired entries.
    if (windows.size >= MAX_TRACKED_KEYS) sweep(now);
    const fresh: Window = { count: 1, resetAt: now + windowMs };
    windows.set(key, fresh);
    return {
      allowed: true,
      remaining: limit - 1,
      resetAt: fresh.resetAt,
      retryAfterSeconds: 0,
    };
  }

  existing.count += 1;
  const allowed = existing.count <= limit;

  return {
    allowed,
    remaining: Math.max(0, limit - existing.count),
    resetAt: existing.resetAt,
    retryAfterSeconds: allowed ? 0 : Math.ceil((existing.resetAt - now) / 1000),
  };
}

function sweep(now: number): void {
  for (const [key, window] of windows) {
    if (window.resetAt <= now) windows.delete(key);
  }
}

/** Best-effort client identity. Trusts proxy headers only for rate limiting. */
export function clientKey(request: Request, prefix: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  return `${prefix}:${ip}`;
}

/** Tests only. */
export function resetRateLimits(): void {
  windows.clear();
}
