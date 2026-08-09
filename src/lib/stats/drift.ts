/**
 * Drift detection.
 *
 * A scorer that agreed with humans 94% of the time in March can quietly fall to
 * 78% by June — new products, new agent cohorts, a reworded question, a model
 * update. Nobody notices, because the dashboard still shows one lifetime
 * average. This module compares a recent window against a baseline and says
 * whether the change is larger than sampling noise.
 */

import type { ScorePair } from "./agreement";
import { clamp01, wilsonInterval } from "./agreement";

/** A double-scored conversation with the time the human review landed. */
export interface TimedScorePair extends ScorePair {
  /** Epoch milliseconds. */
  reviewedAt: number;
}

export interface DriftResult {
  /** True when the drop is both material and statistically distinguishable. */
  drifting: boolean;
  baselineRate: number;
  recentRate: number;
  /** recentRate − baselineRate. Negative means agreement is degrading. */
  delta: number;
  baselineSize: number;
  recentSize: number;
  /** Two-proportion z statistic. */
  z: number;
  /** Two-sided p-value. */
  pValue: number;
}

export interface RollingPoint {
  /** Window end, epoch milliseconds. */
  timestamp: number;
  agreementRate: number;
  sampleSize: number;
  low: number;
  high: number;
}

export interface DriftOptions {
  /** Length of the recent window in days. */
  recentDays: number;
  /** Minimum observations in each window before a verdict is offered. */
  minWindowSize: number;
  /** Ignore drops smaller than this, however significant. */
  minMaterialDelta: number;
  /** Significance level for the two-proportion test. */
  alpha: number;
  /** Evaluation time, epoch milliseconds. Injected so tests are deterministic. */
  now: number;
}

export const DEFAULT_DRIFT_OPTIONS: Omit<DriftOptions, "now"> = {
  recentDays: 14,
  minWindowSize: 20,
  minMaterialDelta: 0.05,
  alpha: 0.05,
};

const DAY_MS = 86_400_000;

/**
 * Split pairs into baseline (older) and recent windows and test the difference.
 */
export function detectDrift(
  pairs: readonly TimedScorePair[],
  options: DriftOptions,
): DriftResult {
  const cutoff = options.now - options.recentDays * DAY_MS;

  let baselineMatches = 0;
  let baselineSize = 0;
  let recentMatches = 0;
  let recentSize = 0;

  for (const pair of pairs) {
    const agreed = pair.autoValue === pair.humanValue ? 1 : 0;
    if (pair.reviewedAt >= cutoff) {
      recentSize += 1;
      recentMatches += agreed;
    } else {
      baselineSize += 1;
      baselineMatches += agreed;
    }
  }

  const baselineRate = baselineSize > 0 ? baselineMatches / baselineSize : 0;
  const recentRate = recentSize > 0 ? recentMatches / recentSize : 0;
  const delta = recentRate - baselineRate;

  const underpowered =
    baselineSize < options.minWindowSize || recentSize < options.minWindowSize;

  if (underpowered) {
    return {
      drifting: false,
      baselineRate,
      recentRate,
      delta,
      baselineSize,
      recentSize,
      z: 0,
      pValue: 1,
    };
  }

  const { z, pValue } = twoProportionTest(
    recentMatches,
    recentSize,
    baselineMatches,
    baselineSize,
  );

  return {
    drifting: delta <= -options.minMaterialDelta && pValue < options.alpha,
    baselineRate,
    recentRate,
    delta,
    baselineSize,
    recentSize,
    z,
    pValue,
  };
}

/** Pooled two-proportion z-test. */
export function twoProportionTest(
  successesA: number,
  totalA: number,
  successesB: number,
  totalB: number,
): { z: number; pValue: number } {
  if (totalA === 0 || totalB === 0) return { z: 0, pValue: 1 };

  const pA = successesA / totalA;
  const pB = successesB / totalB;
  const pooled = (successesA + successesB) / (totalA + totalB);
  const variance = pooled * (1 - pooled) * (1 / totalA + 1 / totalB);

  // Zero variance means both windows are unanimous and identical.
  if (variance <= 0) return { z: 0, pValue: 1 };

  const z = (pA - pB) / Math.sqrt(variance);
  const pValue = 2 * (1 - normalCdf(Math.abs(z)));
  return { z, pValue: clamp01(pValue) };
}

/**
 * Rolling agreement series for the control chart.
 * Each point covers `windowDays` ending at that point.
 */
export function rollingAgreement(
  pairs: readonly TimedScorePair[],
  options: { windowDays: number; stepDays: number; points: number; now: number },
): RollingPoint[] {
  const { windowDays, stepDays, points, now } = options;
  if (points <= 0) return [];

  const sorted = [...pairs].sort((a, b) => a.reviewedAt - b.reviewedAt);
  const series: RollingPoint[] = [];

  for (let i = points - 1; i >= 0; i -= 1) {
    const end = now - i * stepDays * DAY_MS;
    const start = end - windowDays * DAY_MS;

    let matches = 0;
    let size = 0;
    for (const pair of sorted) {
      if (pair.reviewedAt > start && pair.reviewedAt <= end) {
        size += 1;
        if (pair.autoValue === pair.humanValue) matches += 1;
      }
    }

    const interval = wilsonInterval(matches, size);
    series.push({
      timestamp: end,
      agreementRate: size > 0 ? matches / size : 0,
      sampleSize: size,
      low: interval.low,
      high: interval.high,
    });
  }

  return series;
}

/**
 * Standard normal CDF via the Abramowitz & Stegun 7.1.26 error-function
 * approximation. Absolute error below 1.5e-7 — far tighter than anything
 * a QA sample size can justify.
 */
export function normalCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

export function erf(x: number): number {
  // The polynomial coefficients sum to 0.999999999 rather than 1, so the
  // approximation leaves ~1e-9 of residue at the origin. erf(0) is exactly 0,
  // and pinning it keeps normalCdf(0) at exactly 0.5 — which matters because
  // that is the value a zero-difference z-test produces.
  if (x === 0) return 0;

  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x);

  const p = 0.3275911;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;

  const t = 1 / (1 + p * absX);
  const y =
    1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);

  return sign * y;
}
