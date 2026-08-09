/**
 * Agreement statistics.
 *
 * The whole product rests on one question: when the AI scorer and a human
 * reviewer look at the same conversation and the same scorecard question, how
 * often do they land on the same answer — and how sure are we of that number?
 *
 * Everything here is pure, dependency-free and deterministic so it can be
 * unit-tested against textbook values.
 */

export type QuestionKind = "binary" | "scale";

/** One conversation scored twice: once by the AI, once by a human. */
export interface ScorePair {
  /** AI-produced value. Binary questions use 0 | 1. */
  autoValue: number;
  /** Human-produced value, treated as ground truth. */
  humanValue: number;
}

export interface Interval {
  low: number;
  high: number;
}

export interface AgreementSummary {
  /** Number of double-scored conversations. */
  sampleSize: number;
  /** Count of exact matches. */
  matches: number;
  /** matches / sampleSize. NaN-free: 0 when there is no sample. */
  agreementRate: number;
  /** 95% Wilson score interval around agreementRate. */
  interval: Interval;
  /**
   * Chance-corrected agreement. `null` when undefined — which happens when
   * every observation falls in a single category, so chance agreement is 1.
   */
  kappa: number | null;
  /** Share of pairs where the AI scored the agent more favourably than the human. */
  lenientRate: number;
  /** Share of pairs where the AI scored the agent less favourably than the human. */
  strictRate: number;
  /**
   * Mean signed error (auto − human). Positive means the AI inflates scores.
   * For binary questions this equals lenientRate − strictRate.
   */
  meanSignedError: number;
  /** Mean absolute error. Only meaningful for scale questions. */
  meanAbsoluteError: number;
  /** For scale questions: share of pairs within one scale point. 1 for binary. */
  withinOneRate: number;
}

/** z for a two-sided 95% interval. */
export const Z_95 = 1.959963984540054;

/**
 * Wilson score interval for a binomial proportion.
 *
 * Preferred over the normal approximation because QA questions routinely sit
 * near 100% agreement with small samples, where the normal approximation
 * produces bounds above 1 and badly understates uncertainty.
 */
export function wilsonInterval(successes: number, total: number, z: number = Z_95): Interval {
  if (!Number.isFinite(successes) || !Number.isFinite(total)) {
    throw new TypeError("wilsonInterval expects finite numbers");
  }
  if (total < 0 || successes < 0) throw new RangeError("counts must be non-negative");
  if (successes > total) throw new RangeError("successes cannot exceed total");
  if (total === 0) return { low: 0, high: 1 };

  const p = successes / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const centre = (p + z2 / (2 * total)) / denom;
  const margin = (z / denom) * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total));

  return {
    low: clamp01(centre - margin),
    high: clamp01(centre + margin),
  };
}

/**
 * Cohen's kappa across an arbitrary set of categories.
 *
 * Raw agreement flatters questions with lopsided answers: if 97% of calls pass
 * a question, a scorer that always says "pass" looks 97% accurate while
 * carrying no information. Kappa strips that out.
 */
export function cohensKappa(pairs: readonly ScorePair[]): number | null {
  const n = pairs.length;
  if (n === 0) return null;

  const categories = new Set<number>();
  for (const pair of pairs) {
    categories.add(pair.autoValue);
    categories.add(pair.humanValue);
  }
  const labels = [...categories].sort((a, b) => a - b);

  const autoTotals = new Map<number, number>();
  const humanTotals = new Map<number, number>();
  let observed = 0;

  for (const pair of pairs) {
    autoTotals.set(pair.autoValue, (autoTotals.get(pair.autoValue) ?? 0) + 1);
    humanTotals.set(pair.humanValue, (humanTotals.get(pair.humanValue) ?? 0) + 1);
    if (pair.autoValue === pair.humanValue) observed += 1;
  }

  const po = observed / n;
  let pe = 0;
  for (const label of labels) {
    pe += ((autoTotals.get(label) ?? 0) / n) * ((humanTotals.get(label) ?? 0) / n);
  }

  // Perfect chance agreement: kappa is 0/0 and genuinely undefined.
  if (Math.abs(1 - pe) < 1e-12) return null;

  return (po - pe) / (1 - pe);
}

/** Full summary for one scorecard question. */
export function summarise(pairs: readonly ScorePair[], kind: QuestionKind): AgreementSummary {
  const sampleSize = pairs.length;

  if (sampleSize === 0) {
    return {
      sampleSize: 0,
      matches: 0,
      agreementRate: 0,
      interval: { low: 0, high: 1 },
      kappa: null,
      lenientRate: 0,
      strictRate: 0,
      meanSignedError: 0,
      meanAbsoluteError: 0,
      withinOneRate: 0,
    };
  }

  let matches = 0;
  let lenient = 0;
  let strict = 0;
  let signedTotal = 0;
  let absoluteTotal = 0;
  let withinOne = 0;

  for (const pair of pairs) {
    const delta = pair.autoValue - pair.humanValue;
    signedTotal += delta;
    absoluteTotal += Math.abs(delta);

    if (delta === 0) matches += 1;
    else if (delta > 0) lenient += 1;
    else strict += 1;

    if (Math.abs(delta) <= 1) withinOne += 1;
  }

  return {
    sampleSize,
    matches,
    agreementRate: matches / sampleSize,
    interval: wilsonInterval(matches, sampleSize),
    kappa: cohensKappa(pairs),
    lenientRate: lenient / sampleSize,
    strictRate: strict / sampleSize,
    meanSignedError: signedTotal / sampleSize,
    meanAbsoluteError: absoluteTotal / sampleSize,
    withinOneRate: kind === "binary" ? matches / sampleSize : withinOne / sampleSize,
  };
}

/**
 * Sample size needed for a Wilson interval no wider than `targetWidth`
 * at the observed rate. Used to tell a QA lead "review 40 more calls
 * on this question and you'll have an answer".
 */
export function samplesNeeded(
  observedRate: number,
  targetWidth: number,
  z: number = Z_95,
): number {
  const p = clamp01(observedRate);
  if (targetWidth <= 0 || targetWidth >= 1) throw new RangeError("targetWidth must be in (0,1)");

  // Search upward: the Wilson width is monotonically decreasing in n, so a
  // simple scan is exact, cheap and avoids inverting the formula by hand.
  for (let n = 1; n <= 100_000; n += 1) {
    const { low, high } = wilsonInterval(Math.round(p * n), n, z);
    if (high - low <= targetWidth) return n;
  }
  return 100_000;
}

/** Distance from a bound below which a value is treated as sitting on it. */
const BOUNDARY_EPSILON = 1e-9;

export function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  // Floating-point arithmetic lands a mathematically exact 1 on
  // 0.9999999999999999, which then renders as a confusing "100.0%" that is
  // nonetheless reported as below the threshold. Snap it.
  if (value >= 1 - BOUNDARY_EPSILON) return 1;
  if (value <= BOUNDARY_EPSILON) return 0;
  return value;
}
