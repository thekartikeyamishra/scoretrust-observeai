/**
 * Analysis.
 *
 * Reads stored evaluations, runs the statistics, and returns the model the
 * dashboard renders. Kept separate from both storage and presentation so it can
 * be exercised without a database or a browser.
 */

import { env } from "@/lib/env";
import { summarise, type AgreementSummary, type ScorePair } from "@/lib/stats/agreement";
import {
  DEFAULT_DRIFT_OPTIONS,
  detectDrift,
  rollingAgreement,
  type DriftResult,
  type RollingPoint,
  type TimedScorePair,
} from "@/lib/stats/drift";
import {
  recommend,
  VERDICT_ORDER,
  type Recommendation,
  type Thresholds,
  type Verdict,
} from "@/lib/stats/recommend";
import {
  getCoverage,
  getPairs,
  getQuestion,
  listQuestions,
  type CoverageStats,
  type PairRow,
  type QuestionRow,
} from "@/lib/store/repository";

export interface QuestionAnalysis {
  question: QuestionRow;
  summary: AgreementSummary;
  drift: DriftResult;
  recommendation: Recommendation;
}

export interface AgentBreakdown {
  agentId: string;
  agentName: string;
  team: string;
  sampleSize: number;
  agreementRate: number;
  low: number;
  high: number;
  meanSignedError: number;
}

export interface Portfolio {
  questions: QuestionAnalysis[];
  coverage: CoverageStats;
  thresholds: Thresholds;
  counts: Record<Verdict, number>;
  /** Evaluations per month currently submitted without a reliable basis. */
  exposedMonthly: number;
  /** Share of monthly volume sitting on cleared questions. */
  automationReadyShare: number;
  generatedAt: number;
}

export function thresholds(): Thresholds {
  const config = env();
  return {
    minSampleSize: config.MIN_SAMPLE_SIZE,
    autoSubmitFloor: config.AUTO_SUBMIT_FLOOR,
    quarantineFloor: config.QUARANTINE_FLOOR,
  };
}

function toScorePairs(rows: readonly PairRow[]): ScorePair[] {
  return rows.map((row) => ({ autoValue: row.autoValue, humanValue: row.humanValue }));
}

function toTimedPairs(rows: readonly PairRow[]): TimedScorePair[] {
  return rows.map((row) => ({
    autoValue: row.autoValue,
    humanValue: row.humanValue,
    reviewedAt: row.reviewedAt,
  }));
}

export function analyseQuestion(
  question: QuestionRow,
  rows: readonly PairRow[],
  limits: Thresholds,
  now: number,
): QuestionAnalysis {
  const summary = summarise(toScorePairs(rows), question.kind);
  const drift = detectDrift(toTimedPairs(rows), { ...DEFAULT_DRIFT_OPTIONS, now });
  const recommendation = recommend({
    summary,
    drift,
    monthlyVolume: question.monthlyVolume,
    thresholds: limits,
  });

  return { question, summary, drift, recommendation };
}

/** Whole-scorecard view, ordered by urgency. */
export function buildPortfolio(now: number = Date.now()): Portfolio {
  const limits = thresholds();
  const questions = listQuestions();

  const analyses = questions.map((question) =>
    analyseQuestion(question, getPairs(question.id), limits, now),
  );

  analyses.sort((a, b) => {
    const byVerdict =
      VERDICT_ORDER[a.recommendation.verdict] - VERDICT_ORDER[b.recommendation.verdict];
    if (byVerdict !== 0) return byVerdict;
    return b.recommendation.riskScore - a.recommendation.riskScore;
  });

  const counts: Record<Verdict, number> = {
    cleared: 0,
    review: 0,
    quarantine: 0,
    insufficient: 0,
  };
  let exposedMonthly = 0;
  let clearedVolume = 0;
  let totalVolume = 0;

  for (const analysis of analyses) {
    counts[analysis.recommendation.verdict] += 1;
    totalVolume += analysis.question.monthlyVolume;

    if (analysis.recommendation.verdict === "cleared") {
      clearedVolume += analysis.question.monthlyVolume;
    } else {
      exposedMonthly += analysis.recommendation.monthlyMisScored;
    }
  }

  return {
    questions: analyses,
    coverage: getCoverage(),
    thresholds: limits,
    counts,
    exposedMonthly,
    automationReadyShare: totalVolume > 0 ? clearedVolume / totalVolume : 0,
    generatedAt: now,
  };
}

export interface QuestionDetail extends QuestionAnalysis {
  series: RollingPoint[];
  agents: AgentBreakdown[];
}

export function buildQuestionDetail(
  questionId: string,
  now: number = Date.now(),
): QuestionDetail | null {
  const question = getQuestion(questionId);
  if (!question) return null;

  const rows = getPairs(questionId);
  const analysis = analyseQuestion(question, rows, thresholds(), now);

  const series = rollingAgreement(toTimedPairs(rows), {
    windowDays: 14,
    stepDays: 7,
    points: 12,
    now,
  });

  return { ...analysis, series, agents: agentBreakdown(rows) };
}

/**
 * Per-agent agreement for one question.
 * A question can look healthy overall while the AI systematically misreads one
 * team — accented speech, a different call script, a specialised queue. Those
 * are the cases that damage trust in the programme fastest.
 */
export function agentBreakdown(rows: readonly PairRow[]): AgentBreakdown[] {
  const grouped = new Map<string, PairRow[]>();
  for (const row of rows) {
    const bucket = grouped.get(row.agentId);
    if (bucket) bucket.push(row);
    else grouped.set(row.agentId, [row]);
  }

  const results: AgentBreakdown[] = [];
  for (const [agentId, bucket] of grouped) {
    const first = bucket[0];
    if (!first) continue;

    const summary = summarise(toScorePairs(bucket), "binary");
    results.push({
      agentId,
      agentName: first.agentName,
      team: first.team,
      sampleSize: summary.sampleSize,
      agreementRate: summary.agreementRate,
      low: summary.interval.low,
      high: summary.interval.high,
      meanSignedError: summary.meanSignedError,
    });
  }

  return results.sort((a, b) => a.agreementRate - b.agreementRate);
}

/** Portfolio-wide agent view, pooling every question. */
export function buildAgentPortfolio(): AgentBreakdown[] {
  const questions = listQuestions();
  const pooled: PairRow[] = [];
  for (const question of questions) {
    pooled.push(...getPairs(question.id));
  }
  return agentBreakdown(pooled);
}
