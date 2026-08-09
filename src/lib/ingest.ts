/**
 * Ingestion.
 *
 * Webhooks and backfill both land here, so a record arriving live is stored
 * exactly the same way as one pulled from history. Duplicates are expected —
 * webhook senders retry, and a backfill window usually overlaps data already
 * held — so every write is idempotent on the evaluation id.
 */

import { log } from "@/lib/logger";
import {
  insertEvaluation,
  upsertQuestion,
  upsertScorecard,
  type QuestionRow,
} from "@/lib/store/repository";
import { normaliseEvaluation, type RawEvaluation } from "@/lib/observe/types";

export interface IngestResult {
  ingested: number;
  skipped: number;
  rejected: number;
}

export interface QuestionDefinition {
  id: string;
  code: string;
  text: string;
  kind: "binary" | "scale";
  scaleMax: number;
  category: string;
}

/**
 * Register the scorecard and its questions.
 * Monthly volume is recalculated from stored data afterwards, so it is
 * seeded at zero here rather than guessed.
 */
export function registerScorecard(
  scorecardId: string,
  scorecardName: string,
  questions: QuestionDefinition[],
): void {
  upsertScorecard(scorecardId, scorecardName);
  for (const question of questions) {
    upsertQuestion({
      ...question,
      scorecardId,
      monthlyVolume: 0,
    });
  }
}

/** Store a batch. Unknown questions are skipped, never invented. */
export function ingestEvaluations(
  raw: readonly RawEvaluation[],
  knownQuestions: ReadonlySet<string>,
): IngestResult {
  let ingested = 0;
  let skipped = 0;
  let rejected = 0;

  for (const item of raw) {
    let normalised;
    try {
      normalised = normaliseEvaluation(item);
    } catch {
      rejected += 1;
      continue;
    }

    const answers = normalised.answers.filter((answer) => knownQuestions.has(answer.questionId));
    if (answers.length === 0) {
      rejected += 1;
      continue;
    }

    const stored = insertEvaluation({
      id: normalised.id,
      conversationId: normalised.conversationId,
      scorecardId: normalised.scorecardId,
      agentId: normalised.agentId,
      agentName: normalised.agentName,
      team: normalised.team,
      source: normalised.source,
      reviewerId: normalised.reviewerId,
      occurredAt: normalised.occurredAt,
      answers,
    });

    if (stored) ingested += 1;
    else skipped += 1;
  }

  if (rejected > 0) {
    log.warn("Skipped evaluations that could not be mapped to the scorecard", { rejected });
  }

  return { ingested, skipped, rejected };
}

/** Recalculate how many evaluations per month touch each question. */
export function refreshVolumes(questions: readonly QuestionRow[], counts: Map<string, number>, days: number): void {
  const monthsCovered = Math.max(1, days / 30);
  for (const question of questions) {
    const total = counts.get(question.id) ?? 0;
    upsertQuestion({
      ...question,
      monthlyVolume: Math.round(total / monthsCovered),
    });
  }
}
