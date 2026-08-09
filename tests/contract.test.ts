import { describe, expect, it } from "vitest";
import {
  normaliseEvaluation,
  toEpochMillis,
  toNumericScore,
  webhookSchema,
} from "@/lib/observe/types";

describe("toNumericScore", () => {
  it("maps the many spellings of pass and fail", () => {
    for (const value of ["yes", "Y", "true", "PASS", "met", "Compliant"]) {
      expect(toNumericScore(value)).toBe(1);
    }
    for (const value of ["no", "N", "false", "FAIL", "not met", "non-compliant"]) {
      expect(toNumericScore(value)).toBe(0);
    }
  });

  it("maps booleans", () => {
    expect(toNumericScore(true)).toBe(1);
    expect(toNumericScore(false)).toBe(0);
  });

  it("keeps rating scales intact", () => {
    expect(toNumericScore(4)).toBe(4);
    expect(toNumericScore("3")).toBe(3);
  });

  it("returns null for not-applicable rather than scoring it zero", () => {
    // Coercing N/A to 0 would manufacture disagreement that never happened.
    for (const value of ["n/a", "N/A", "not applicable", "skipped", ""]) {
      expect(toNumericScore(value)).toBeNull();
    }
  });

  it("returns null for values it cannot interpret", () => {
    expect(toNumericScore("mostly?")).toBeNull();
    expect(toNumericScore(Number.NaN)).toBeNull();
  });
});

describe("toEpochMillis", () => {
  it("parses ISO timestamps", () => {
    expect(toEpochMillis("2026-03-01T12:00:00.000Z")).toBe(Date.UTC(2026, 2, 1, 12));
  });

  it("promotes second-precision epochs to milliseconds", () => {
    expect(toEpochMillis(1_780_000_000)).toBe(1_780_000_000_000);
  });

  it("leaves millisecond epochs alone", () => {
    expect(toEpochMillis(1_780_000_000_000)).toBe(1_780_000_000_000);
  });
});

const base = {
  evaluationId: "ev_1",
  conversationId: "conv_1",
  scorecardId: "sc_1",
  source: "human" as const,
  agentId: "ag_1",
  agentName: "Test Agent",
  team: "Team A",
  reviewerId: "rv_1",
  occurredAt: "2026-03-01T12:00:00.000Z",
};

describe("normaliseEvaluation", () => {
  it("normalises a mixed-format payload", () => {
    const result = normaliseEvaluation({
      ...base,
      answers: [
        { questionId: "q1", value: "yes" },
        { questionId: "q2", value: false },
        { questionId: "q3", value: 4 },
      ],
    });

    expect(result.answers).toEqual([
      { questionId: "q1", value: 1 },
      { questionId: "q2", value: 0 },
      { questionId: "q3", value: 4 },
    ]);
    expect(result.occurredAt).toBe(Date.UTC(2026, 2, 1, 12));
  });

  it("drops unscorable answers but keeps the rest", () => {
    const result = normaliseEvaluation({
      ...base,
      answers: [
        { questionId: "q1", value: "yes" },
        { questionId: "q2", value: "n/a" },
      ],
    });
    expect(result.answers).toHaveLength(1);
    expect(result.answers[0]!.questionId).toBe("q1");
  });

  it("refuses an evaluation with nothing scorable left", () => {
    expect(() =>
      normaliseEvaluation({ ...base, answers: [{ questionId: "q1", value: "n/a" }] }),
    ).toThrow(/no scorable answers/i);
  });
});

describe("webhookSchema", () => {
  it("accepts a well-formed delivery", () => {
    const parsed = webhookSchema.safeParse({
      deliveryId: "dlv_1",
      event: "evaluation.completed",
      data: { ...base, answers: [{ questionId: "q1", value: "yes" }] },
    });
    expect(parsed.success).toBe(true);
  });

  it("applies defaults for optional agent details", () => {
    const parsed = webhookSchema.parse({
      deliveryId: "dlv_1",
      event: "evaluation.completed",
      data: {
        evaluationId: "ev_1",
        conversationId: "conv_1",
        scorecardId: "sc_1",
        source: "auto",
        agentId: "ag_1",
        occurredAt: 1_780_000_000_000,
        answers: [{ questionId: "q1", value: true }],
      },
    });
    expect(parsed.data.agentName).toBe("Unknown agent");
    expect(parsed.data.team).toBe("unassigned");
    expect(parsed.data.reviewerId).toBeNull();
  });

  it("rejects a payload that cannot be attributed to AI or human", () => {
    const parsed = webhookSchema.safeParse({
      deliveryId: "dlv_1",
      event: "evaluation.completed",
      data: { ...base, source: "unknown", answers: [{ questionId: "q1", value: 1 }] },
    });
    expect(parsed.success).toBe(false);
  });

  it("rejects an evaluation carrying no answers", () => {
    const parsed = webhookSchema.safeParse({
      deliveryId: "dlv_1",
      event: "evaluation.completed",
      data: { ...base, answers: [] },
    });
    expect(parsed.success).toBe(false);
  });
});
