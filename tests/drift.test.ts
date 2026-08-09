import { describe, expect, it } from "vitest";
import {
  DEFAULT_DRIFT_OPTIONS,
  detectDrift,
  erf,
  normalCdf,
  rollingAgreement,
  twoProportionTest,
  type TimedScorePair,
} from "@/lib/stats/drift";

const NOW = Date.UTC(2026, 5, 1);
const DAY = 86_400_000;

/** Build pairs at a fixed age with a given agreement rate. */
function window_(count: number, agreeCount: number, daysAgo: number): TimedScorePair[] {
  return Array.from({ length: count }, (_, index) => ({
    autoValue: 1,
    humanValue: index < agreeCount ? 1 : 0,
    reviewedAt: NOW - daysAgo * DAY,
  }));
}

describe("erf and normalCdf", () => {
  it("matches known values of the error function", () => {
    expect(erf(0)).toBeCloseTo(0, 6);
    expect(erf(1)).toBeCloseTo(0.8427008, 5);
    expect(erf(-1)).toBeCloseTo(-0.8427008, 5);
  });

  it("matches known values of the standard normal CDF", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.959964)).toBeCloseTo(0.975, 5);
    expect(normalCdf(-1.959964)).toBeCloseTo(0.025, 5);
  });
});

describe("twoProportionTest", () => {
  it("reproduces a worked z-test", () => {
    const { z, pValue } = twoProportionTest(80, 100, 60, 100);
    expect(z).toBeCloseTo(3.0861, 3);
    expect(pValue).toBeCloseTo(0.00203, 4);
  });

  it("reports no signal when the proportions are identical", () => {
    const { z, pValue } = twoProportionTest(50, 100, 50, 100);
    expect(z).toBeCloseTo(0, 10);
    expect(pValue).toBeCloseTo(1, 10);
  });

  it("handles empty windows without dividing by zero", () => {
    expect(twoProportionTest(0, 0, 5, 10)).toEqual({ z: 0, pValue: 1 });
  });
});

describe("detectDrift", () => {
  const options = { ...DEFAULT_DRIFT_OPTIONS, now: NOW };

  it("flags a large, significant drop", () => {
    const sample = [
      ...window_(200, 190, 60), // baseline: 95%
      ...window_(200, 140, 3), //  recent:  70%
    ];
    const result = detectDrift(sample, options);

    expect(result.drifting).toBe(true);
    expect(result.baselineRate).toBeCloseTo(0.95, 10);
    expect(result.recentRate).toBeCloseTo(0.7, 10);
    expect(result.delta).toBeLessThan(0);
    expect(result.pValue).toBeLessThan(0.05);
  });

  it("ignores a drop too small to matter operationally", () => {
    const sample = [...window_(500, 475, 60), ...window_(500, 470, 3)];
    expect(detectDrift(sample, options).drifting).toBe(false);
  });

  it("stays quiet when the recent window is underpowered", () => {
    // A 5-call window can show a huge swing purely by chance.
    const sample = [...window_(200, 190, 60), ...window_(5, 1, 2)];
    const result = detectDrift(sample, options);
    expect(result.drifting).toBe(false);
    expect(result.recentSize).toBe(5);
  });

  it("does not flag improvement as drift", () => {
    const sample = [...window_(200, 140, 60), ...window_(200, 190, 3)];
    const result = detectDrift(sample, options);
    expect(result.delta).toBeGreaterThan(0);
    expect(result.drifting).toBe(false);
  });
});

describe("rollingAgreement", () => {
  it("returns the requested number of points, oldest first", () => {
    const sample = window_(100, 90, 5);
    const series = rollingAgreement(sample, {
      windowDays: 7,
      stepDays: 7,
      points: 6,
      now: NOW,
    });

    expect(series).toHaveLength(6);
    for (let i = 1; i < series.length; i += 1) {
      expect(series[i]!.timestamp).toBeGreaterThan(series[i - 1]!.timestamp);
    }
  });

  it("puts observations in the window that contains them", () => {
    const sample = window_(40, 30, 2);
    const series = rollingAgreement(sample, {
      windowDays: 7,
      stepDays: 7,
      points: 3,
      now: NOW,
    });

    const latest = series.at(-1)!;
    expect(latest.sampleSize).toBe(40);
    expect(latest.agreementRate).toBeCloseTo(0.75, 10);

    // Older windows contain nothing and must not invent a rate.
    expect(series[0]!.sampleSize).toBe(0);
    expect(series[0]!.agreementRate).toBe(0);
  });

  it("returns an empty series when no points are requested", () => {
    expect(rollingAgreement([], { windowDays: 7, stepDays: 7, points: 0, now: NOW })).toEqual([]);
  });
});
