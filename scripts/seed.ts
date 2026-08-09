/**
 * Load the synthetic tenant.
 *
 *   npm run seed              load sample data
 *   npm run seed -- --fresh   wipe first, then load
 *
 * Runs the generated records through the same ingestion path webhooks use, so
 * seeding exercises the real pipeline rather than writing straight to tables.
 *
 * Configuration is read lazily inside `env()`, so loading the .env files at the
 * top of `main` is early enough despite the static imports below.
 */

import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { loadEnvFiles } from "./load-env";

import { buildPortfolio } from "@/lib/analysis";
import { env } from "@/lib/env";
import { ingestEvaluations, refreshVolumes, registerScorecard } from "@/lib/ingest";
import {
  DEFAULT_GENERATE_OPTIONS,
  generateEvaluations,
  MOCK_QUESTIONS,
  MOCK_SCORECARD_ID,
  MOCK_SCORECARD_NAME,
} from "@/lib/observe/mock";
import { pct, VERDICT_LABEL } from "@/lib/stats/recommend";
import { closeDb, db } from "@/lib/store/db";
import { finishSync, getCoverage, listQuestions, startSync } from "@/lib/store/repository";

function main(): void {
  loadEnvFiles();

  if (process.argv.includes("--fresh")) {
    const file = env().DATABASE_FILE;
    const resolved = path.isAbsolute(file) ? file : path.join(process.cwd(), file);
    for (const suffix of ["", "-wal", "-shm"]) {
      const target = `${resolved}${suffix}`;
      if (existsSync(target)) rmSync(target);
    }
    console.log(`Removed the existing database at ${resolved}`);
  }

  const now = Date.now();
  db();
  const syncId = startSync("seed");

  try {
    registerScorecard(
      MOCK_SCORECARD_ID,
      MOCK_SCORECARD_NAME,
      MOCK_QUESTIONS.map((question) => ({
        id: question.id,
        code: question.code,
        text: question.text,
        kind: question.kind,
        scaleMax: question.scaleMax,
        category: question.category,
      })),
    );

    const options = { ...DEFAULT_GENERATE_OPTIONS, now };
    console.log(
      `Generating ${options.conversations.toLocaleString()} conversations across ${options.days} days...`,
    );

    const evaluations = generateEvaluations(options);
    const known = new Set(MOCK_QUESTIONS.map((question) => question.id));
    const result = ingestEvaluations(evaluations, known);

    console.log(
      `Stored ${result.ingested.toLocaleString()} evaluations ` +
        `(${result.skipped.toLocaleString()} already present, ${result.rejected.toLocaleString()} unusable).`,
    );

    // Volume per question drives the risk ranking, so derive it from what landed.
    const counts = new Map<string, number>();
    for (const evaluation of evaluations) {
      if (evaluation.source !== "auto") continue;
      for (const answer of evaluation.answers) {
        counts.set(answer.questionId, (counts.get(answer.questionId) ?? 0) + 1);
      }
    }
    refreshVolumes(listQuestions(), counts, options.days);
    finishSync(syncId, "ok", result.ingested, result.skipped);

    report(now);
  } catch (error) {
    finishSync(syncId, "failed", 0, 0, error instanceof Error ? error.message : "unknown");
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}

function report(now: number): void {
  const coverage = getCoverage();
  console.log("");
  console.log("Coverage");
  console.log(`  AI evaluations       ${coverage.autoEvaluations.toLocaleString()}`);
  console.log(`  Human evaluations    ${coverage.humanEvaluations.toLocaleString()}`);
  console.log(`  Double-scored calls  ${coverage.doubleScored.toLocaleString()}`);
  console.log(`  Agents               ${coverage.agents}`);

  const portfolio = buildPortfolio(now);
  console.log("");
  console.log("Verdicts");
  for (const { question, summary, recommendation } of portfolio.questions) {
    const band = `[${pct(summary.interval.low)} - ${pct(summary.interval.high)}]`;
    console.log(
      `  ${question.code}  ${VERDICT_LABEL[recommendation.verdict].padEnd(16)}` +
        `${pct(summary.agreementRate).padStart(7)}  ${band.padEnd(20)}` +
        `n=${String(summary.sampleSize).padStart(4)}  ${question.text}`,
    );
  }

  console.log("");
  console.log(
    `Exposure: roughly ${portfolio.exposedMonthly.toLocaleString()} evaluations a month ` +
      `are submitted on questions that are not cleared.`,
  );
  console.log(`Automation-ready share of volume: ${pct(portfolio.automationReadyShare)}`);
  console.log("");
  console.log("Done. Start the app with: npm run dev");
}

main();
