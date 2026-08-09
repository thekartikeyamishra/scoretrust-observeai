/**
 * Observe.AI API client.
 *
 * Pull-based backfill, used to load history before webhooks take over.
 * Webhooks keep the picture current; this fills in what happened before the
 * integration existed.
 *
 * ── Confirm before going live ────────────────────────────────────────────
 * `EVALUATIONS_PATH` and the query parameter names below reflect the common
 * shape of evaluation-listing endpoints. Check them against your tenant's
 * developer documentation and adjust here — the rest of the codebase does not
 * reference any vendor URL.
 */

import { env } from "@/lib/env";
import { log } from "@/lib/logger";
import { evaluationSchema, type RawEvaluation } from "./types";

const EVALUATIONS_PATH = "/v1/evaluations";
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;
const PAGE_LIMIT = 200;

export interface FetchWindow {
  since: Date;
  until: Date;
  scorecardId?: string;
}

export interface EvaluationPage {
  evaluations: RawEvaluation[];
  nextCursor: string | null;
}

export class ObserveApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ObserveApiError";
  }
}

/** One page of evaluations. */
export async function fetchEvaluations(
  window: FetchWindow,
  cursor: string | null = null,
): Promise<EvaluationPage> {
  const config = env();
  if (!config.OBSERVE_API_TOKEN) {
    throw new ObserveApiError("OBSERVE_API_TOKEN is not set.", 401, false);
  }

  const url = new URL(EVALUATIONS_PATH, config.OBSERVE_API_BASE_URL);
  url.searchParams.set("start_time", window.since.toISOString());
  url.searchParams.set("end_time", window.until.toISOString());
  url.searchParams.set("limit", String(PAGE_LIMIT));
  if (window.scorecardId) url.searchParams.set("scorecard_id", window.scorecardId);
  if (cursor) url.searchParams.set("cursor", cursor);

  const body = await requestWithRetry(url, config.OBSERVE_API_TOKEN);

  const evaluations: RawEvaluation[] = [];
  let rejected = 0;

  const items = Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : [];
  for (const item of items) {
    const parsed = evaluationSchema.safeParse(item);
    if (parsed.success) evaluations.push(parsed.data);
    else rejected += 1;
  }

  if (rejected > 0) {
    // Never log the payload itself — it can contain conversation content.
    log.warn("Rejected evaluations that did not match the expected shape", {
      rejected,
      accepted: evaluations.length,
    });
  }

  const nextCursor =
    typeof body?.next_cursor === "string" && body.next_cursor.length > 0
      ? body.next_cursor
      : null;

  return { evaluations, nextCursor };
}

/** Walk every page in the window, with a hard page cap as a runaway guard. */
export async function* iterateEvaluations(
  window: FetchWindow,
  maxPages = 100,
): AsyncGenerator<RawEvaluation[]> {
  let cursor: string | null = null;
  let page = 0;

  do {
    const result: EvaluationPage = await fetchEvaluations(window, cursor);
    yield result.evaluations;
    cursor = result.nextCursor;
    page += 1;
  } while (cursor && page < maxPages);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function requestWithRetry(url: URL, token: string): Promise<any> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "User-Agent": "ScoreTrust/1.0",
        },
        signal: controller.signal,
        cache: "no-store",
      });

      if (response.ok) return await response.json();

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === MAX_ATTEMPTS) {
        throw new ObserveApiError(
          `Observe.AI responded ${response.status}.`,
          response.status,
          retryable,
        );
      }

      await backoff(attempt, response.headers.get("retry-after"));
    } catch (error) {
      lastError = error;
      if (error instanceof ObserveApiError) throw error;
      if (attempt === MAX_ATTEMPTS) break;
      await backoff(attempt, null);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new ObserveApiError(
    `Could not reach Observe.AI after ${MAX_ATTEMPTS} attempts: ${
      lastError instanceof Error ? lastError.message : "unknown error"
    }`,
    503,
    true,
  );
}

/** Exponential backoff with jitter, honouring Retry-After when present. */
async function backoff(attempt: number, retryAfter: string | null): Promise<void> {
  const headerSeconds = retryAfter ? Number(retryAfter) : NaN;
  const base = Number.isFinite(headerSeconds)
    ? headerSeconds * 1000
    : Math.min(8000, 2 ** attempt * 250);
  const jitter = Math.random() * 250;
  await new Promise((resolve) => setTimeout(resolve, base + jitter));
}
