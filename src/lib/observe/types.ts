/**
 * The contract with Observe.AI.
 *
 * This is an anti-corruption layer. ScoreTrust never reads a vendor payload
 * directly — everything is validated and normalised here, so a change on their
 * side is a change to this one file rather than a change to the analysis code.
 *
 * ── Mapping to your tenant ───────────────────────────────────────────────
 * The shapes below cover the fields ScoreTrust needs: who was evaluated, which
 * scorecard question, what score, and whether the score came from the AI or a
 * person. Field *names* vary between tenants and API versions. If yours differ,
 * edit `normaliseEvaluation` only — nothing downstream needs to change.
 *
 * The one field that must be right is `source`. ScoreTrust exists to compare AI
 * scores against human scores, so a payload that cannot be attributed to one or
 * the other is rejected rather than guessed at.
 */

import { z } from "zod";

/** A single answer on a scorecard. */
export const answerSchema = z.object({
  questionId: z.string().min(1),
  /** Accepts booleans, "yes"/"no", numeric ratings, or a raw number. */
  value: z.union([z.boolean(), z.number(), z.string()]),
});

export const evaluationSchema = z.object({
  evaluationId: z.string().min(1),
  conversationId: z.string().min(1),
  scorecardId: z.string().min(1),
  /** "auto" for AI-generated, "human" for an analyst-submitted evaluation. */
  source: z.enum(["auto", "human"]),
  agentId: z.string().min(1),
  agentName: z.string().default("Unknown agent"),
  team: z.string().default("unassigned"),
  reviewerId: z.string().nullable().default(null),
  /** ISO 8601 timestamp, or epoch milliseconds. */
  occurredAt: z.union([z.string(), z.number()]),
  answers: z.array(answerSchema).min(1),
});

export const webhookSchema = z.object({
  /** Unique per delivery attempt. Used for replay protection. */
  deliveryId: z.string().min(1),
  event: z.string().min(1),
  data: evaluationSchema,
});

export type RawEvaluation = z.infer<typeof evaluationSchema>;
export type WebhookPayload = z.infer<typeof webhookSchema>;

export interface NormalisedEvaluation {
  id: string;
  conversationId: string;
  scorecardId: string;
  source: "auto" | "human";
  agentId: string;
  agentName: string;
  team: string;
  reviewerId: string | null;
  occurredAt: number;
  answers: { questionId: string; value: number }[];
}

/** Events that carry a completed evaluation. Anything else is acknowledged and dropped. */
export const SUPPORTED_EVENTS = new Set([
  "evaluation.completed",
  "evaluation.updated",
  "auto_qa.evaluation.completed",
  "manual_qa.evaluation.submitted",
]);

/**
 * Convert a scorecard answer to a number.
 * Binary questions become 0 or 1; rating questions keep their scale.
 * Returns null for values that carry no score, such as "not applicable" —
 * these are dropped rather than coerced, because scoring an N/A as zero would
 * manufacture disagreement that never happened.
 */
export function toNumericScore(value: boolean | number | string): number | null {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;

  const normalised = value.trim().toLowerCase();
  if (normalised === "") return null;

  const positive = ["yes", "y", "true", "pass", "passed", "met", "compliant"];
  const negative = ["no", "n", "false", "fail", "failed", "not met", "non-compliant"];
  const skip = ["n/a", "na", "not applicable", "unscored", "skipped", "null"];

  if (positive.includes(normalised)) return 1;
  if (negative.includes(normalised)) return 0;
  if (skip.includes(normalised)) return null;

  const parsed = Number(normalised);
  return Number.isFinite(parsed) ? parsed : null;
}

export function toEpochMillis(value: string | number): number {
  if (typeof value === "number") {
    return value < 1e12 ? value * 1000 : value;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

/**
 * Normalise a validated payload. Throws when every answer is unscorable,
 * because an evaluation with no usable answers is not worth storing.
 */
export function normaliseEvaluation(raw: RawEvaluation): NormalisedEvaluation {
  const answers = raw.answers
    .map((answer) => ({
      questionId: answer.questionId,
      value: toNumericScore(answer.value),
    }))
    .filter((answer): answer is { questionId: string; value: number } => answer.value !== null);

  if (answers.length === 0) {
    throw new Error(`Evaluation ${raw.evaluationId} contained no scorable answers.`);
  }

  return {
    id: raw.evaluationId,
    conversationId: raw.conversationId,
    scorecardId: raw.scorecardId,
    source: raw.source,
    agentId: raw.agentId,
    agentName: raw.agentName,
    team: raw.team,
    reviewerId: raw.reviewerId,
    occurredAt: toEpochMillis(raw.occurredAt),
    answers,
  };
}
