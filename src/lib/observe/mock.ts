/**
 * Synthetic tenant.
 *
 * Lets the whole product run with no credentials, which is the difference
 * between a reviewer trying it and a reviewer closing the tab. The data is
 * generated from a fixed seed, so every run produces the same figures and
 * screenshots stay honest.
 *
 * The scenario is a collections contact centre — a vertical where QA questions
 * carry real regulatory weight. Each question is given a distinct behaviour so
 * the dashboard demonstrates every verdict the engine can reach:
 *
 *   objective compliance checks  → high agreement, cleared for auto-submit
 *   subjective soft-skill checks → poor agreement, quarantined
 *   a question that degrades     → drift detected in the recent window
 *   a newly added question       → too few human reviews to judge
 */

import type { RawEvaluation } from "./types";

export const MOCK_SCORECARD_ID = "sc_collections_v4";
export const MOCK_SCORECARD_NAME = "Collections QA v4";

export interface MockQuestion {
  id: string;
  code: string;
  text: string;
  kind: "binary" | "scale";
  scaleMax: number;
  category: string;
  /** Long-run probability the AI and a human land on the same answer. */
  baseAgreement: number;
  /** Of the disagreements, the share where the AI scores the agent higher. */
  lenientShare: number;
  /** Agreement in the final `driftDays` window, when the question degrades. */
  driftedAgreement?: number;
  /** Share of evaluations that include this question at all. */
  coverage: number;
}

export const MOCK_QUESTIONS: MockQuestion[] = [
  {
    id: "q_mini_miranda",
    code: "Q01",
    text: "Read the mini-Miranda disclosure before discussing the debt",
    kind: "binary",
    scaleMax: 1,
    category: "Compliance",
    baseAgreement: 0.985,
    lenientShare: 0.4,
    coverage: 1,
  },
  {
    id: "q_identity",
    code: "Q02",
    text: "Verified the customer's identity with two data points",
    kind: "binary",
    scaleMax: 1,
    category: "Compliance",
    baseAgreement: 0.964,
    lenientShare: 0.45,
    coverage: 1,
  },
  {
    id: "q_recording_notice",
    code: "Q03",
    text: "Stated the call recording notice",
    kind: "binary",
    scaleMax: 1,
    category: "Compliance",
    baseAgreement: 0.991,
    lenientShare: 0.5,
    coverage: 1,
  },
  {
    id: "q_acknowledge",
    code: "Q04",
    text: "Acknowledged the customer's stated hardship",
    kind: "binary",
    scaleMax: 1,
    category: "Soft skills",
    baseAgreement: 0.823,
    lenientShare: 0.78,
    coverage: 1,
  },
  {
    id: "q_empathy",
    code: "Q05",
    text: "Demonstrated empathy appropriate to the customer's situation",
    kind: "binary",
    scaleMax: 1,
    category: "Soft skills",
    baseAgreement: 0.708,
    lenientShare: 0.82,
    coverage: 1,
  },
  {
    id: "q_payment_plan",
    code: "Q06",
    text: "Offered a payment arrangement the customer qualified for",
    kind: "binary",
    scaleMax: 1,
    category: "Resolution",
    baseAgreement: 0.881,
    lenientShare: 0.35,
    coverage: 1,
  },
  {
    id: "q_prohibited",
    code: "Q07",
    text: "Avoided prohibited or threatening language",
    kind: "binary",
    scaleMax: 1,
    category: "Compliance",
    baseAgreement: 0.973,
    lenientShare: 0.3,
    coverage: 1,
  },
  {
    id: "q_next_steps",
    code: "Q08",
    text: "Confirmed clear next steps before ending the call",
    kind: "binary",
    scaleMax: 1,
    category: "Resolution",
    baseAgreement: 0.942,
    lenientShare: 0.6,
    driftedAgreement: 0.771,
    coverage: 1,
  },
  {
    id: "q_overall",
    code: "Q09",
    text: "Overall call handling",
    kind: "scale",
    scaleMax: 5,
    category: "Holistic",
    baseAgreement: 0.642,
    lenientShare: 0.62,
    coverage: 1,
  },
  {
    id: "q_disposition",
    code: "Q10",
    text: "Selected the correct call disposition code",
    kind: "binary",
    scaleMax: 1,
    category: "Process",
    baseAgreement: 0.9,
    lenientShare: 0.5,
    // Added to the scorecard recently, so barely any human reviews exist yet.
    coverage: 0.06,
  },
];

const AGENTS = [
  { id: "ag_101", name: "Priya Raman", team: "Early stage" },
  { id: "ag_102", name: "Marcus Bell", team: "Early stage" },
  { id: "ag_103", name: "Dana Whitfield", team: "Early stage" },
  { id: "ag_104", name: "Tobias Lang", team: "Late stage" },
  { id: "ag_105", name: "Ines Ferreira", team: "Late stage" },
  { id: "ag_106", name: "Samuel Okoro", team: "Late stage" },
  { id: "ag_107", name: "Hannah Vogt", team: "Hardship" },
  { id: "ag_108", name: "Rafael Duarte", team: "Hardship" },
];

const REVIEWERS = ["rv_01", "rv_02", "rv_03", "rv_04"];

export interface GenerateOptions {
  /** Conversations to simulate. Each gets one AI evaluation. */
  conversations: number;
  /** Share of conversations that also receive a human evaluation. */
  humanReviewRate: number;
  /** History depth in days. */
  days: number;
  /** Length of the degraded window at the end of the period. */
  driftDays: number;
  seed: number;
  now: number;
}

export const DEFAULT_GENERATE_OPTIONS: Omit<GenerateOptions, "now"> = {
  conversations: 7200,
  humanReviewRate: 0.085,
  days: 90,
  driftDays: 14,
  seed: 20260808,
};

const DAY_MS = 86_400_000;

/** Small, fast, seedable PRNG. Reproducible across platforms. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Produce AI and human evaluations for the simulated period.
 * Returns a flat list ready for the same ingestion path webhooks use.
 */
export function generateEvaluations(options: GenerateOptions): RawEvaluation[] {
  const random = mulberry32(options.seed);
  const results: RawEvaluation[] = [];
  const driftCutoff = options.now - options.driftDays * DAY_MS;

  for (let index = 0; index < options.conversations; index += 1) {
    const agent = AGENTS[Math.floor(random() * AGENTS.length)]!;
    const occurredAt = options.now - Math.floor(random() * options.days * DAY_MS);
    const conversationId = `conv_${index.toString().padStart(6, "0")}`;

    const included = MOCK_QUESTIONS.filter((question) => random() < question.coverage);
    if (included.length === 0) continue;

    // The AI scores every call. Agents genuinely pass most checks.
    const autoAnswers = included.map((question) => ({
      questionId: question.id,
      value: question.kind === "scale" ? sampleRating(random) : (random() < 0.88 ? 1 : 0),
    }));

    results.push({
      evaluationId: `ev_auto_${index}`,
      conversationId,
      scorecardId: MOCK_SCORECARD_ID,
      source: "auto",
      agentId: agent.id,
      agentName: agent.name,
      team: agent.team,
      reviewerId: null,
      occurredAt,
      answers: autoAnswers,
    });

    // Only a slice of calls get a human review, as in any real QA programme.
    if (random() >= options.humanReviewRate) continue;

    const humanAnswers = included.map((question, position) => {
      const autoValue = autoAnswers[position]!.value;
      const drifted = question.driftedAgreement !== undefined && occurredAt >= driftCutoff;
      const agreement = drifted ? question.driftedAgreement! : question.baseAgreement;

      if (random() < agreement) {
        return { questionId: question.id, value: autoValue };
      }
      return {
        questionId: question.id,
        value: disagree(random, question, autoValue),
      };
    });

    results.push({
      evaluationId: `ev_human_${index}`,
      conversationId,
      scorecardId: MOCK_SCORECARD_ID,
      source: "human",
      agentId: agent.id,
      agentName: agent.name,
      team: agent.team,
      reviewerId: REVIEWERS[Math.floor(random() * REVIEWERS.length)]!,
      // Human review lands a little after the call.
      occurredAt: occurredAt + Math.floor(random() * 2 * DAY_MS),
      answers: humanAnswers,
    });
  }

  return results;
}

/** Ratings cluster high, as they do on real scorecards. */
function sampleRating(random: () => number): number {
  const roll = random();
  if (roll < 0.42) return 5;
  if (roll < 0.74) return 4;
  if (roll < 0.9) return 3;
  if (roll < 0.97) return 2;
  return 1;
}

/**
 * Produce a human score that differs from the AI score, respecting the
 * question's tendency for the AI to be too generous or too harsh.
 */
function disagree(random: () => number, question: MockQuestion, autoValue: number): number {
  if (question.kind === "binary") {
    return autoValue === 1 ? 0 : 1;
  }

  // The AI being lenient means the human scores lower than the AI did.
  const humanScoresLower = random() < question.lenientShare;
  const magnitude = random() < 0.72 ? 1 : 2;
  const candidate = humanScoresLower ? autoValue - magnitude : autoValue + magnitude;

  return Math.min(question.scaleMax, Math.max(1, candidate));
}
