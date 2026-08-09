import { describe, expect, it } from "vitest";
import { computeSignature, verifySignature } from "@/lib/observe/signature";

const SECRET = "test-secret";
const BODY = '{"deliveryId":"dlv_1","event":"evaluation.completed"}';
const NOW = 1_780_000_000_000;

function signed(timestamp: string, body = BODY, secret = SECRET) {
  return computeSignature(secret, timestamp, body);
}

describe("verifySignature", () => {
  it("accepts a correctly signed request", () => {
    const timestamp = String(NOW);
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: signed(timestamp),
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: true });
  });

  it("accepts the sha256= prefixed form", () => {
    const timestamp = String(NOW);
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: `sha256=${signed(timestamp)}`,
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result.valid).toBe(true);
  });

  it("accepts second-precision timestamps", () => {
    const seconds = String(Math.floor(NOW / 1000));
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: signed(seconds),
      timestampHeader: seconds,
      secret: SECRET,
      now: NOW,
    });
    expect(result.valid).toBe(true);
  });

  it("rejects a missing signature", () => {
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: null,
      timestampHeader: String(NOW),
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "missing" });
  });

  it("rejects a request signed with the wrong secret", () => {
    const timestamp = String(NOW);
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: signed(timestamp, BODY, "wrong-secret"),
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "mismatch" });
  });

  it("rejects a body altered after signing", () => {
    const timestamp = String(NOW);
    const signature = signed(timestamp);
    const result = verifySignature({
      rawBody: BODY.replace("dlv_1", "dlv_2"),
      signatureHeader: signature,
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "mismatch" });
  });

  it("rejects a captured request replayed hours later", () => {
    const timestamp = String(NOW - 6 * 60 * 60 * 1000);
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: signed(timestamp),
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "stale" });
  });

  it("rejects a timestamp from the far future", () => {
    const timestamp = String(NOW + 6 * 60 * 60 * 1000);
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: signed(timestamp),
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "stale" });
  });

  it("rejects a non-hex signature without throwing", () => {
    const timestamp = String(NOW);
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: "not-a-hex-digest!!",
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "malformed" });
  });

  it("rejects a signature of the wrong length without throwing", () => {
    // timingSafeEqual throws on length mismatch; the guard must catch it first.
    const timestamp = String(NOW);
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: "abcd",
      timestampHeader: timestamp,
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "mismatch" });
  });

  it("rejects a non-numeric timestamp", () => {
    const result = verifySignature({
      rawBody: BODY,
      signatureHeader: signed("nonsense"),
      timestampHeader: "nonsense",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ valid: false, reason: "malformed" });
  });
});
