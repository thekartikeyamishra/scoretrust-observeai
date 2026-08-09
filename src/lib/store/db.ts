/**
 * Storage.
 *
 * Uses Node's built-in SQLite (Node 22.5+), so there is no native compilation,
 * no postinstall download and no database server to run. That matters for a
 * tool a QA lead is meant to try in five minutes on a Windows laptop.
 *
 * Every query below is standard SQL against a narrow repository interface, so
 * moving to Postgres later is a driver swap rather than a rewrite.
 */

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { env } from "@/lib/env";

let instance: DatabaseSync | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS scorecard (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS question (
  id            TEXT PRIMARY KEY,
  scorecard_id  TEXT NOT NULL REFERENCES scorecard(id) ON DELETE CASCADE,
  code          TEXT NOT NULL,
  text          TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('binary','scale')),
  scale_max     INTEGER NOT NULL DEFAULT 1,
  category      TEXT NOT NULL DEFAULT 'general',
  monthly_volume INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_question_scorecard ON question(scorecard_id);

CREATE TABLE IF NOT EXISTS evaluation (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL,
  scorecard_id    TEXT NOT NULL REFERENCES scorecard(id) ON DELETE CASCADE,
  agent_id        TEXT NOT NULL,
  agent_name      TEXT NOT NULL,
  team            TEXT NOT NULL DEFAULT 'unassigned',
  source          TEXT NOT NULL CHECK (source IN ('auto','human')),
  reviewer_id     TEXT,
  occurred_at     INTEGER NOT NULL,
  received_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_conversation ON evaluation(conversation_id);
CREATE INDEX IF NOT EXISTS idx_eval_source ON evaluation(source);
CREATE INDEX IF NOT EXISTS idx_eval_agent ON evaluation(agent_id);

CREATE TABLE IF NOT EXISTS answer (
  evaluation_id TEXT NOT NULL REFERENCES evaluation(id) ON DELETE CASCADE,
  question_id   TEXT NOT NULL REFERENCES question(id) ON DELETE CASCADE,
  value         REAL NOT NULL,
  PRIMARY KEY (evaluation_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_answer_question ON answer(question_id);

-- Replay protection for inbound webhooks.
CREATE TABLE IF NOT EXISTS webhook_receipt (
  delivery_id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_receipt_time ON webhook_receipt(received_at);

CREATE TABLE IF NOT EXISTS sync_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at  INTEGER NOT NULL,
  finished_at INTEGER,
  source      TEXT NOT NULL,
  ingested    INTEGER NOT NULL DEFAULT 0,
  skipped     INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'running',
  detail      TEXT
);
`;

export function db(): DatabaseSync {
  if (instance) return instance;

  const file = env().DATABASE_FILE;
  const resolved = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
  mkdirSync(path.dirname(resolved), { recursive: true });

  const connection = new DatabaseSync(resolved);
  connection.exec(SCHEMA);
  instance = connection;
  return connection;
}

/** Run a function inside a transaction, rolling back on any throw. */
export function transact<T>(fn: () => T): T {
  const connection = db();
  connection.exec("BEGIN");
  try {
    const result = fn();
    connection.exec("COMMIT");
    return result;
  } catch (error) {
    connection.exec("ROLLBACK");
    throw error;
  }
}

export function closeDb(): void {
  instance?.close();
  instance = null;
}
