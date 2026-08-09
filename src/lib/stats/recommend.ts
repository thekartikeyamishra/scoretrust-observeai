/**
 * Verdicts.
 *
 * Statistics are not the deliverable. A QA lead needs one instruction per
 * scorecard question: can the AI submit this one on its own, does it need a
 * human in the loop, or should it stop scoring this question entirely?
 *
 * The rule is deliberately conservative: decisions use the *lower bound* of the
 * confidence interval, never the point estimate. A question sitting at 92%
 * agreement on 25 samples has a lower bound near 75% — that is not ready to
 * ship, and treating it as ready is exactly how QA programmes lose agent trust.
 */

import type { AgreementSummary } from "./agreement";
import { samplesNeeded } from "./agreement";
import type { DriftResult } from "./drift";

export type Verdict = "cleared" | "review" | "quarantine" | "insufficient";

export interface Thresholds {
  /** Human-reviewed pairs required before any verdict is issued. */
  minSampleSize: number;
  /** Interval lower bound required to clear a question for auto-submit. */
  autoSubmitFloor: number;
  /** Interval lower bound below which a question is pulled from automation. */
  quarantineFloor: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  minSampleSize: 30,
  autoSubmitFloor: 0.9,
  quarantineFloor: 0.75,
};

export interface Recommendation {
  verdict: Verdict;
  /** One-line instruction written for a QA lead, not an engineer. */
  headline: string;
  /** Why the verdict landed where it did. */
  reason: string;
  /**
   * Ranking weight, higher is more urgent. Combines how far below the bar the
   * question sits with how many evaluations it touches.
   */
  riskScore: number;
  /** Extra human reviews needed to reach a usable interval, 0 when adequate. */
  additionalSamplesNeeded: number;
  /** Estimated mis-scored evaluations per month at current volume. */
  monthlyMisScored: number;
  /** Which direction the AI errs, when it errs. */
  biasDirection: "lenient" | "strict" | "balanced";
}

export interface RecommendationInput {
  summary: AgreementSummary;
  drift: DriftResult;
  /** Evaluations per month that include this question. */
  monthlyVolume: number;
  thresholds: Thresholds;
}

export function recommend(input: RecommendationInput): Recommendation {
  const { summary, drift, monthlyVolume, thresholds } = input;
  const { interval, sampleSize, agreementRate } = summary;

  const biasDirection = classifyBias(summary);
  const monthlyMisScored = Math.round(monthlyVolume * (1 - agreementRate));

  // Not enough evidence to say anything. This is a verdict, not a gap.
  if (sampleSize < thresholds.minSampleSize) {
    const target = Math.max(thresholds.minSampleSize, samplesNeeded(agreementRate, 0.15));
    return {
      verdict: "insufficient",
      headline: "Not enough human reviews to judge",
      reason: `Only ${sampleSize} double-scored ${plural(sampleSize, "call")} on this question. Agreement could plausibly be anywhere from ${pct(interval.low)} to ${pct(interval.high)}.`,
      riskScore: 25 + Math.min(25, monthlyVolume / 1000),
      additionalSamplesNeeded: Math.max(0, target - sampleSize),
      monthlyMisScored,
      biasDirection,
    };
  }

  if (interval.low < thresholds.quarantineFloor) {
    return {
      verdict: "quarantine",
      headline: "Stop auto-scoring this question",
      reason: `Agreement is at least ${pct(interval.low)}, below the ${pct(thresholds.quarantineFloor)} floor. At current volume this mis-scores about ${monthlyMisScored.toLocaleString()} ${plural(monthlyMisScored, "evaluation")} a month.`,
      riskScore: 100 + shortfallWeight(thresholds.quarantineFloor - interval.low, monthlyVolume),
      additionalSamplesNeeded: 0,
      monthlyMisScored,
      biasDirection,
    };
  }

  if (drift.drifting) {
    return {
      verdict: "review",
      headline: "Agreement is falling",
      reason: `Down from ${pct(drift.baselineRate)} to ${pct(drift.recentRate)} in the last window (p = ${drift.pValue.toFixed(3)}). Something changed — check whether the question wording, the agent cohort or the call mix moved.`,
      riskScore: 80 + shortfallWeight(Math.abs(drift.delta), monthlyVolume),
      additionalSamplesNeeded: 0,
      monthlyMisScored,
      biasDirection,
    };
  }

  if (interval.low >= thresholds.autoSubmitFloor) {
    return {
      verdict: "cleared",
      headline: "Safe to auto-submit",
      reason: `Agreement is at least ${pct(interval.low)} across ${sampleSize} double-scored ${plural(sampleSize, "call")}, clearing the ${pct(thresholds.autoSubmitFloor)} bar.`,
      riskScore: Math.max(0, 10 - interval.low * 10),
      additionalSamplesNeeded: 0,
      monthlyMisScored,
      biasDirection,
    };
  }

  const target = samplesNeeded(agreementRate, 0.08);
  return {
    verdict: "review",
    headline: "Keep a human on this one",
    reason: `Agreement is at least ${pct(interval.low)}, short of the ${pct(thresholds.autoSubmitFloor)} auto-submit bar. Use AI suggestions here, but have a reviewer confirm before submitting.`,
    riskScore: 50 + shortfallWeight(thresholds.autoSubmitFloor - interval.low, monthlyVolume),
    additionalSamplesNeeded: Math.max(0, target - sampleSize),
    monthlyMisScored,
    biasDirection,
  };
}

function classifyBias(summary: AgreementSummary): "lenient" | "strict" | "balanced" {
  const gap = summary.lenientRate - summary.strictRate;
  // Below two points of separation the direction is noise, not a pattern.
  if (Math.abs(gap) < 0.02) return "balanced";
  return gap > 0 ? "lenient" : "strict";
}

/**
 * Weight a shortfall by how much traffic it touches. A 5-point gap on a
 * question asked 40,000 times a month outranks a 15-point gap on one asked 200
 * times. Log-scaled so a very large queue cannot swamp the quality signal.
 */
function shortfallWeight(shortfall: number, monthlyVolume: number): number {
  const volumeFactor = Math.log10(Math.max(10, monthlyVolume)) / 5;
  return shortfall * 100 * (0.5 + volumeFactor);
}

export function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function plural(count: number, word: string): string {
  return count === 1 ? word : `${word}s`;
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  cleared: "Cleared",
  review: "Needs review",
  quarantine: "Quarantine",
  insufficient: "Not enough data",
};

export const VERDICT_ORDER: Record<Verdict, number> = {
  quarantine: 0,
  review: 1,
  insufficient: 2,
  cleared: 3,
};
