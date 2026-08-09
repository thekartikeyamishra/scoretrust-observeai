import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { ingestEvaluations, refreshVolumes } from "@/lib/ingest";
import { log } from "@/lib/logger";
import { iterateEvaluations, ObserveApiError } from "@/lib/observe/client";
import { clientKey, rateLimit } from "@/lib/ratelimit";
import { finishSync, listQuestions, startSync } from "@/lib/store/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  days: z.number().int().min(1).max(365).default(90),
  scorecardId: z.string().min(1).optional(),
});

/**
 * Backfill history from the Observe.AI API.
 *
 * Webhooks keep the picture current; this fills in what happened before the
 * integration existed. Windows may overlap data already held — ingestion is
 * idempotent, so re-running is safe.
 */
export async function POST(request: Request) {
  const limit = rateLimit(clientKey(request, "sync"), 5, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "A sync is already running or was just started." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  if (env().OBSERVE_MODE !== "live") {
    return NextResponse.json(
      {
        error:
          "OBSERVE_MODE is set to mock. Set it to live and provide OBSERVE_API_TOKEN to backfill, or run `npm run seed` for sample data.",
      },
      { status: 400 },
    );
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "days must be between 1 and 365." }, { status: 400 });
  }

  const questions = listQuestions();
  if (questions.length === 0) {
    return NextResponse.json(
      { error: "No scorecard registered. Load your scorecard definition first." },
      { status: 409 },
    );
  }

  const known = new Set(questions.map((question) => question.id));
  const until = new Date();
  const since = new Date(until.getTime() - parsed.data.days * 86_400_000);
  const syncId = startSync("api");

  let ingested = 0;
  let skipped = 0;
  const counts = new Map<string, number>();

  try {
    for await (const page of iterateEvaluations({
      since,
      until,
      scorecardId: parsed.data.scorecardId,
    })) {
      const result = ingestEvaluations(page, known);
      ingested += result.ingested;
      skipped += result.skipped;

      for (const evaluation of page) {
        if (evaluation.source !== "auto") continue;
        for (const answer of evaluation.answers) {
          counts.set(answer.questionId, (counts.get(answer.questionId) ?? 0) + 1);
        }
      }
    }

    refreshVolumes(listQuestions(), counts, parsed.data.days);
    finishSync(syncId, "ok", ingested, skipped);
    log.info("Backfill finished", { ingested, skipped, days: parsed.data.days });

    return NextResponse.json({ ok: true, ingested, skipped, days: parsed.data.days });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    finishSync(syncId, "failed", ingested, skipped, message);
    log.error("Backfill failed", { message, ingested });

    const status = error instanceof ObserveApiError ? (error.retryable ? 503 : 502) : 500;
    return NextResponse.json({ error: message, ingested, skipped }, { status });
  }
}
