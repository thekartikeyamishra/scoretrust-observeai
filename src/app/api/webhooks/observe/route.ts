import { NextResponse } from "next/server";
import { env } from "@/lib/env";
import { ingestEvaluations } from "@/lib/ingest";
import { log } from "@/lib/logger";
import { clientKey, rateLimit } from "@/lib/ratelimit";
import { verifySignature } from "@/lib/observe/signature";
import { SUPPORTED_EVENTS, webhookSchema } from "@/lib/observe/types";
import { claimDelivery, listQuestions, pruneDeliveries } from "@/lib/store/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How long a delivery id is remembered for replay protection. */
const REPLAY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Inbound evaluations from Observe.AI.
 *
 * This route is deliberately outside the session check — it authenticates with
 * an HMAC signature instead, because the caller is a server, not a person.
 *
 * Responses are chosen with the sender's retry logic in mind: anything the
 * sender could fix by retrying returns 5xx, anything it cannot returns 2xx or
 * 4xx so it stops trying. A payload we cannot use is not an outage.
 */
export async function POST(request: Request) {
  const limit = rateLimit(clientKey(request, "webhook"), 600, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Rate limited." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  // The signature covers the exact bytes sent. Parsing first and
  // re-serialising would reorder keys and break the digest.
  const rawBody = await request.text();
  if (rawBody.length > 2_000_000) {
    return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  }

  const verification = verifySignature({
    rawBody,
    signatureHeader:
      request.headers.get("x-observe-signature") ?? request.headers.get("x-signature"),
    timestampHeader:
      request.headers.get("x-observe-timestamp") ?? request.headers.get("x-timestamp"),
    secret: env().OBSERVE_WEBHOOK_SECRET,
  });

  if (!verification.valid) {
    log.warn("Rejected webhook", { reason: verification.reason });
    return NextResponse.json({ error: "Signature verification failed." }, { status: 401 });
  }

  const parsed = webhookSchema.safeParse(safeJson(rawBody));
  if (!parsed.success) {
    // Malformed bodies will never succeed on retry. Acknowledge and move on.
    log.warn("Discarded malformed webhook body");
    return NextResponse.json({ accepted: false, reason: "unrecognised payload" }, { status: 202 });
  }

  const payload = parsed.data;

  if (!SUPPORTED_EVENTS.has(payload.event)) {
    return NextResponse.json({ accepted: false, reason: "event not handled" }, { status: 202 });
  }

  // Senders retry on timeout, so the same delivery can arrive more than once.
  if (!claimDelivery(payload.deliveryId)) {
    return NextResponse.json({ accepted: true, duplicate: true }, { status: 200 });
  }

  try {
    const known = new Set(listQuestions().map((question) => question.id));
    if (known.size === 0) {
      // No scorecard registered yet — a configuration problem, and one the
      // sender can usefully retry after it is fixed.
      return NextResponse.json(
        { error: "No scorecard is registered. Run a backfill first." },
        { status: 503 },
      );
    }

    const result = ingestEvaluations([payload.data], known);

    // Opportunistic cleanup, cheap enough to run inline.
    if (Math.random() < 0.01) pruneDeliveries(REPLAY_WINDOW_MS);

    log.info("Ingested webhook", {
      event: payload.event,
      ingested: result.ingested,
      skipped: result.skipped,
    });

    return NextResponse.json({ accepted: true, ...result }, { status: 200 });
  } catch (error) {
    log.error("Webhook ingestion failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return NextResponse.json({ error: "Could not store the evaluation." }, { status: 500 });
  }
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
