import { describe, expect, it } from "vitest";
import { summarise, type ScorePair } from "@/lib/stats/agreement";
import { DEFAULT_DRIFT_OPTIONS, detectDrift, type TimedScorePair } from "@/lib/stats/drift";
import { DEFAULT_THRESHOLDS, recommend } from "@/lib/stats/recommend";

const NOW = Date.UTC(2026, 5, 1);
const DAY = 86_400_000;

function build(count: number, agreeCount: number, lenient = true): ScorePair[] {
  return Array.from({ length: count }, (_, index) =>
    index < agreeCount
      ? { autoValue: 1, humanValue: 1 }
      : lenient
        ? { autoValue: 1, humanValue: 0 }
        : { autoValue: 0, humanValue: 1 },
  );
}

function quietDrift() {
  return detectDrift([], { ...DEFAULT_DRIFT_OPTIONS, now: NOW });
}

function run(sample: ScorePair[], monthlyVolume = 5000, drift = quietDrift()) {
  return recommend({
    summary: summarise(sample, "binary"),
    drift,
    monthlyVolume,
    thresholds: DEFAULT_THRESHOLDS,
  });
}

describe("recommend", () => {
  it("clears a question with high agreement on a large sample", () => {
    const result = run(build(600, 588)); // 98%
    expect(result.verdict).toBe("cleared");
    expect(result.headline).toBe("Safe to auto-submit");
    expect(result.additionalSamplesNeeded).toBe(0);
  });

  it("refuses to clear a high point estimate on a thin sample", () => {
    // 24 of 25 is 96% — but the lower bound is near 80%, so it is not ready.
    const result = run(build(25, 24));
    expect(result.verdict).toBe("insufficient");
    expect(result.additionalSamplesNeeded).toBeGreaterThan(0);
  });

  it("quarantines a question whose lower bound falls through the floor", () => {
    const result = run(build(200, 120)); // 60%
    expect(result.verdict).toBe("quarantine");
    expect(result.headline).toBe("Stop auto-scoring this question");
  });

  it("keeps a human on a question sitting between the floors", () => {
    const result = run(build(300, 258)); // 86%
    expect(result.verdict).toBe("review");
    expect(result.headline).toBe("Keep a human on this one");
  });

  it("raises drift ahead of a merely middling score", () => {
    const drifting: TimedScorePair[] = [
      ...Array.from({ length: 200 }, (_, i) => ({
        autoValue: 1,
        humanValue: i < 192 ? 1 : 0,
        reviewedAt: NOW - 60 * DAY,
      })),
      ...Array.from({ length: 200 }, (_, i) => ({
        autoValue: 1,
        humanValue: i < 150 ? 1 : 0,
        reviewedAt: NOW - 3 * DAY,
      })),
    ];
    const drift = detectDrift(drifting, { ...DEFAULT_DRIFT_OPTIONS, now: NOW });
    expect(drift.drifting).toBe(true);

    const result = run(
      drifting.map(({ autoValue, humanValue }) => ({ autoValue, humanValue })),
      5000,
      drift,
    );
    expect(result.verdict).toBe("review");
    expect(result.headline).toBe("Agreement is falling");
  });

  it("names the direction of the error", () => {
    expect(run(build(200, 150, true)).biasDirection).toBe("lenient");
    expect(run(build(200, 150, false)).biasDirection).toBe("strict");
  });

  it("calls an even split of errors balanced", () => {
    const balanced: ScorePair[] = [
      ...build(160, 160),
      ...Array.from({ length: 20 }, () => ({ autoValue: 1, humanValue: 0 })),
      ...Array.from({ length: 20 }, () => ({ autoValue: 0, humanValue: 1 })),
    ];
    expect(run(balanced).biasDirection).toBe("balanced");
  });

  it("translates the error rate into monthly evaluations", () => {
    const result = run(build(200, 180), 10_000); // 90% agreement
    expect(result.monthlyMisScored).toBe(1000);
  });

  it("ranks a bad question on heavy traffic above the same score on light traffic", () => {
    const heavy = run(build(200, 120), 50_000);
    const light = run(build(200, 120), 200);
    expect(heavy.riskScore).toBeGreaterThan(light.riskScore);
  });

  it("ranks quarantine above review above cleared", () => {
    const quarantine = run(build(200, 120));
    const review = run(build(300, 258));
    const cleared = run(build(600, 588));
    expect(quarantine.riskScore).toBeGreaterThan(review.riskScore);
    expect(review.riskScore).toBeGreaterThan(cleared.riskScore);
  });
});
