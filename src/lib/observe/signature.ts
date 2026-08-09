/**
 * Webhook signature verification.
 *
 * Follows the scheme used by most conversation-intelligence platforms: an
 * HMAC-SHA256 over `${timestamp}.${rawBody}`, sent alongside the timestamp so
 * a captured request cannot be replayed indefinitely.
 *
 * The signature is computed over the *raw* body. Parsing first and
 * re-serialising would change key order and whitespace and break the digest,
 * so the route reads text before it reads JSON.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_TOLERANCE_MS = 5 * 60 * 1000;

export interface VerifyInput {
  rawBody: string;
  signatureHeader: string | null;
  timestampHeader: string | null;
  secret: string;
  toleranceMs?: number;
  now?: number;
}

export type VerifyResult =
  | { valid: true }
  | { valid: false; reason: "missing" | "malformed" | "stale" | "mismatch" };

export function computeSignature(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifySignature(input: VerifyInput): VerifyResult {
  const {
    rawBody,
    signatureHeader,
    timestampHeader,
    secret,
    toleranceMs = DEFAULT_TOLERANCE_MS,
    now = Date.now(),
  } = input;

  if (!signatureHeader || !timestampHeader) return { valid: false, reason: "missing" };

  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return { valid: false, reason: "malformed" };
  }

  // Senders vary between seconds and milliseconds; normalise before comparing.
  const timestampMs = timestamp < 1e12 ? timestamp * 1000 : timestamp;
  if (Math.abs(now - timestampMs) > toleranceMs) return { valid: false, reason: "stale" };

  // Accept a bare hex digest or the `sha256=` prefixed form.
  const provided = signatureHeader.startsWith("sha256=")
    ? signatureHeader.slice("sha256=".length)
    : signatureHeader;

  if (!/^[0-9a-f]+$/i.test(provided)) return { valid: false, reason: "malformed" };

  const expected = computeSignature(secret, timestampHeader, rawBody);
  const providedBuffer = Buffer.from(provided.toLowerCase(), "hex");
  const expectedBuffer = Buffer.from(expected, "hex");

  // timingSafeEqual throws on length mismatch, which would itself leak timing.
  if (providedBuffer.length !== expectedBuffer.length) return { valid: false, reason: "mismatch" };
  if (!timingSafeEqual(providedBuffer, expectedBuffer)) return { valid: false, reason: "mismatch" };

  return { valid: true };
}
