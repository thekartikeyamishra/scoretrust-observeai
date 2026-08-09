/**
 * Repository.
 *
 * All SQL lives here. Nothing above this layer knows the storage engine.
 */

import { db, transact } from "./db";
import type { QuestionKind } from "@/lib/stats/agreement";

export interface QuestionRow {
  id: string;
  scorecardId: string;
  code: string;
  text: string;
  kind: QuestionKind;
  scaleMax: number;
  category: string;
  monthlyVolume: number;
}

export interface PairRow {
  autoValue: number;
  humanValue: number;
  reviewedAt: number;
  agentId: string;
  agentName: string;
  team: string;
}

export interface EvaluationInput {
  id: string;
  conversationId: string;
  scorecardId: string;
  agentId: string;
  agentName: string;
  team: string;
  source: "auto" | "human";
  reviewerId: string | null;
  occurredAt: number;
  answers: { questionId: string; value: number }[];
}

/** SQLite returns null-prototype rows; narrow them defensively. */
function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}
function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function upsertScorecard(id: string, name: string): void {
  db()
    .prepare(
      `INSERT INTO scorecard (id, name, created_at) VALUES (?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
    )
    .run(id, name, Date.now());
}

export function upsertQuestion(question: Omit<QuestionRow, "scorecardId"> & { scorecardId: string }): void {
  db()
    .prepare(
      `INSERT INTO question (id, scorecard_id, code, text, kind, scale_max, category, monthly_volume, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         text = excluded.text,
         kind = excluded.kind,
         scale_max = excluded.scale_max,
         category = excluded.category,
         monthly_volume = excluded.monthly_volume`,
    )
    .run(
      question.id,
      question.scorecardId,
      question.code,
      question.text,
      question.kind,
      question.scaleMax,
      question.category,
      question.monthlyVolume,
      Date.now(),
    );
}

/**
 * Insert an evaluation and its answers. Idempotent: a redelivered webhook for
 * an evaluation already stored is ignored rather than double-counted.
 * Returns true when the evaluation was newly stored.
 */
export function insertEvaluation(input: EvaluationInput): boolean {
  return transact(() => {
    const existing = db()
      .prepare("SELECT id FROM evaluation WHERE id = ?")
      .get(input.id);
    if (existing) return false;

    db()
      .prepare(
        `INSERT INTO evaluation
           (id, conversation_id, scorecard_id, agent_id, agent_name, team, source, reviewer_id, occurred_at, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.conversationId,
        input.scorecardId,
        input.agentId,
        input.agentName,
        input.team,
        input.source,
        input.reviewerId,
        input.occurredAt,
        Date.now(),
      );

    const answerStmt = db().prepare(
      `INSERT INTO answer (evaluation_id, question_id, value) VALUES (?, ?, ?)
       ON CONFLICT(evaluation_id, question_id) DO UPDATE SET value = excluded.value`,
    );
    for (const answer of input.answers) {
      answerStmt.run(input.id, answer.questionId, answer.value);
    }

    return true;
  });
}

export function listQuestions(scorecardId?: string): QuestionRow[] {
  const sql = scorecardId
    ? `SELECT * FROM question WHERE scorecard_id = ? ORDER BY code`
    : `SELECT * FROM question ORDER BY code`;
  const rows = scorecardId ? db().prepare(sql).all(scorecardId) : db().prepare(sql).all();

  return rows.map((row) => ({
    id: str(row["id"]),
    scorecardId: str(row["scorecard_id"]),
    code: str(row["code"]),
    text: str(row["text"]),
    kind: str(row["kind"]) === "scale" ? "scale" : "binary",
    scaleMax: num(row["scale_max"], 1),
    category: str(row["category"], "general"),
    monthlyVolume: num(row["monthly_volume"]),
  }));
}

export function getQuestion(id: string): QuestionRow | null {
  const row = db().prepare("SELECT * FROM question WHERE id = ?").get(id);
  if (!row) return null;
  return {
    id: str(row["id"]),
    scorecardId: str(row["scorecard_id"]),
    code: str(row["code"]),
    text: str(row["text"]),
    kind: str(row["kind"]) === "scale" ? "scale" : "binary",
    scaleMax: num(row["scale_max"], 1),
    category: str(row["category"], "general"),
    monthlyVolume: num(row["monthly_volume"]),
  };
}

/**
 * Every conversation scored by both the AI and a human, for one question.
 * This join is the heart of the product.
 */
export function getPairs(questionId: string): PairRow[] {
  const rows = db()
    .prepare(
      `SELECT
         auto_answer.value  AS auto_value,
         human_answer.value AS human_value,
         human_eval.occurred_at AS reviewed_at,
         human_eval.agent_id   AS agent_id,
         human_eval.agent_name AS agent_name,
         human_eval.team       AS team
       FROM evaluation AS auto_eval
       JOIN evaluation AS human_eval
         ON human_eval.conversation_id = auto_eval.conversation_id
        AND human_eval.source = 'human'
       JOIN answer AS auto_answer
         ON auto_answer.evaluation_id = auto_eval.id
        AND auto_answer.question_id = ?
       JOIN answer AS human_answer
         ON human_answer.evaluation_id = human_eval.id
        AND human_answer.question_id = ?
       WHERE auto_eval.source = 'auto'
       ORDER BY human_eval.occurred_at ASC`,
    )
    .all(questionId, questionId);

  return rows.map((row) => ({
    autoValue: num(row["auto_value"]),
    humanValue: num(row["human_value"]),
    reviewedAt: num(row["reviewed_at"]),
    agentId: str(row["agent_id"]),
    agentName: str(row["agent_name"]),
    team: str(row["team"]),
  }));
}

export interface CoverageStats {
  autoEvaluations: number;
  humanEvaluations: number;
  doubleScored: number;
  agents: number;
  earliest: number | null;
  latest: number | null;
}

export function getCoverage(): CoverageStats {
  const totals = db()
    .prepare(
      `SELECT
         SUM(CASE WHEN source = 'auto'  THEN 1 ELSE 0 END) AS auto_count,
         SUM(CASE WHEN source = 'human' THEN 1 ELSE 0 END) AS human_count,
         COUNT(DISTINCT agent_id) AS agent_count,
         MIN(occurred_at) AS earliest,
         MAX(occurred_at) AS latest
       FROM evaluation`,
    )
    .get();

  const overlap = db()
    .prepare(
      `SELECT COUNT(*) AS n FROM (
         SELECT conversation_id
         FROM evaluation
         GROUP BY conversation_id
         HAVING SUM(CASE WHEN source = 'auto'  THEN 1 ELSE 0 END) > 0
            AND SUM(CASE WHEN source = 'human' THEN 1 ELSE 0 END) > 0
       )`,
    )
    .get();

  return {
    autoEvaluations: num(totals?.["auto_count"]),
    humanEvaluations: num(totals?.["human_count"]),
    doubleScored: num(overlap?.["n"]),
    agents: num(totals?.["agent_count"]),
    earliest: totals?.["earliest"] == null ? null : num(totals["earliest"]),
    latest: totals?.["latest"] == null ? null : num(totals["latest"]),
  };
}

/** Returns true when this delivery is new, false when it is a replay. */
export function claimDelivery(deliveryId: string): boolean {
  try {
    db()
      .prepare("INSERT INTO webhook_receipt (delivery_id, received_at) VALUES (?, ?)")
      .run(deliveryId, Date.now());
    return true;
  } catch {
    // Primary-key collision means we have already processed this delivery.
    return false;
  }
}

/** Drop webhook receipts older than the replay window to bound table growth. */
export function pruneDeliveries(olderThanMs: number): number {
  const result = db()
    .prepare("DELETE FROM webhook_receipt WHERE received_at < ?")
    .run(Date.now() - olderThanMs);
  return Number(result.changes ?? 0);
}

export function startSync(source: string): number {
  const result = db()
    .prepare("INSERT INTO sync_log (started_at, source) VALUES (?, ?)")
    .run(Date.now(), source);
  return Number(result.lastInsertRowid ?? 0);
}

export function finishSync(
  id: number,
  status: "ok" | "failed",
  ingested: number,
  skipped: number,
  detail?: string,
): void {
  db()
    .prepare(
      `UPDATE sync_log
       SET finished_at = ?, status = ?, ingested = ?, skipped = ?, detail = ?
       WHERE id = ?`,
    )
    .run(Date.now(), status, ingested, skipped, detail ?? null, id);
}

export interface SyncRow {
  id: number;
  startedAt: number;
  finishedAt: number | null;
  source: string;
  ingested: number;
  skipped: number;
  status: string;
  detail: string | null;
}

export function recentSyncs(limit = 5): SyncRow[] {
  const rows = db()
    .prepare("SELECT * FROM sync_log ORDER BY started_at DESC LIMIT ?")
    .all(limit);

  return rows.map((row) => ({
    id: num(row["id"]),
    startedAt: num(row["started_at"]),
    finishedAt: row["finished_at"] == null ? null : num(row["finished_at"]),
    source: str(row["source"]),
    ingested: num(row["ingested"]),
    skipped: num(row["skipped"]),
    status: str(row["status"]),
    detail: row["detail"] == null ? null : str(row["detail"]),
  }));
}
