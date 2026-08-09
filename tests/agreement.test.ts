import { describe, expect, it } from "vitest";
import {
  cohensKappa,
  samplesNeeded,
  summarise,
  wilsonInterval,
  type ScorePair,
} from "@/lib/stats/agreement";

/** Build `count` identical pairs. */
function pairs(count: number, autoValue: number, humanValue: number): ScorePair[] {
  return Array.from({ length: count }, () => ({ autoValue, humanValue }));
}

describe("wilsonInterval", () => {
  it("matches the published interval for 8 of 10", () => {
    const { low, high } = wilsonInterval(8, 10);
    expect(low).toBeCloseTo(0.4902, 3);
    expect(high).toBeCloseTo(0.9433, 3);
  });

  it("stays inside [0,1] at the boundaries where the normal approximation fails", () => {
    const zero = wilsonInterval(0, 10);
    expect(zero.low).toBe(0);
    expect(zero.high).toBeCloseTo(0.2775, 3);

    const perfect = wilsonInterval(10, 10);
    expect(perfect.high).toBe(1);
    expect(perfect.low).toBeCloseTo(0.7225, 3);
  });

  it("returns full uncertainty for an empty sample", () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it("narrows monotonically as the sample grows", () => {
    const small = wilsonInterval(45, 50);
    const large = wilsonInterval(450, 500);
    expect(large.high - large.low).toBeLessThan(small.high - small.low);
  });

  it("rejects impossible counts", () => {
    expect(() => wilsonInterval(11, 10)).toThrow(RangeError);
    expect(() => wilsonInterval(-1, 10)).toThrow(RangeError);
  });
});

describe("cohensKappa", () => {
  it("reproduces the standard 2x2 worked example", () => {
    const sample: ScorePair[] = [
      ...pairs(20, 1, 1),
      ...pairs(5, 1, 0),
      ...pairs(10, 0, 1),
      ...pairs(15, 0, 0),
    ];
    expect(cohensKappa(sample)).toBeCloseTo(0.4, 10);
  });

  it("returns 1 for perfect agreement across two categories", () => {
    const sample: ScorePair[] = [...pairs(30, 1, 1), ...pairs(20, 0, 0)];
    expect(cohensKappa(sample)).toBeCloseTo(1, 10);
  });

  it("is undefined when every observation sits in one category", () => {
    // A scorer that always says pass on a question everyone passes carries
    // no information, and kappa is genuinely 0/0 here.
    expect(cohensKappa(pairs(50, 1, 1))).toBeNull();
  });

  it("goes negative when agreement is worse than chance", () => {
    const sample: ScorePair[] = [...pairs(20, 1, 0), ...pairs(20, 0, 1)];
    const kappa = cohensKappa(sample);
    expect(kappa).not.toBeNull();
    expect(kappa!).toBeLessThan(0);
  });

  it("returns null for an empty sample", () => {
    expect(cohensKappa([])).toBeNull();
  });
});

describe("summarise", () => {
  it("separates lenient from strict disagreement", () => {
    const sample: ScorePair[] = [
      ...pairs(70, 1, 1), // agree
      ...pairs(20, 1, 0), // AI scored the agent higher — lenient
      ...pairs(10, 0, 1), // AI scored the agent lower — strict
    ];
    const result = summarise(sample, "binary");

    expect(result.sampleSize).toBe(100);
    expect(result.agreementRate).toBeCloseTo(0.7, 10);
    expect(result.lenientRate).toBeCloseTo(0.2, 10);
    expect(result.strictRate).toBeCloseTo(0.1, 10);
    expect(result.meanSignedError).toBeCloseTo(0.1, 10);
  });

  it("credits near misses on scale questions", () => {
    const sample: ScorePair[] = [
      ...pairs(50, 4, 4), // exact
      ...pairs(30, 5, 4), // one point out
      ...pairs(20, 2, 5), // three points out
    ];
    const result = summarise(sample, "scale");

    expect(result.agreementRate).toBeCloseTo(0.5, 10);
    expect(result.withinOneRate).toBeCloseTo(0.8, 10);
    expect(result.meanAbsoluteError).toBeCloseTo((30 * 1 + 20 * 3) / 100, 10);
  });

  it("reports a safe empty state rather than NaN", () => {
    const result = summarise([], "binary");
    expect(result.agreementRate).toBe(0);
    expect(result.kappa).toBeNull();
    expect(result.interval).toEqual({ low: 0, high: 1 });
    expect(Number.isNaN(result.meanSignedError)).toBe(false);
  });
});

describe("samplesNeeded", () => {
  it("demands more reviews for a wider target than a narrow one", () => {
    expect(samplesNeeded(0.9, 0.05)).toBeGreaterThan(samplesNeeded(0.9, 0.2));
  });

  it("produces an interval that actually meets the requested width", () => {
    const n = samplesNeeded(0.85, 0.1);
    const { low, high } = wilsonInterval(Math.round(0.85 * n), n);
    expect(high - low).toBeLessThanOrEqual(0.1 + 1e-9);
  });

  it("rejects a nonsensical target width", () => {
    expect(() => samplesNeeded(0.9, 0)).toThrow(RangeError);
    expect(() => samplesNeeded(0.9, 1)).toThrow(RangeError);
  });
});
