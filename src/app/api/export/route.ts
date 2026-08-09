import { buildPortfolio } from "@/lib/analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * CSV of every question and its verdict.
 *
 * QA calibration sessions run on spreadsheets. Handing a lead a file they can
 * open, sort and paste into their own deck is worth more than another view
 * they have to log into.
 */
export async function GET() {
  const portfolio = buildPortfolio();

  const header = [
    "question_code",
    "question",
    "category",
    "verdict",
    "instruction",
    "agreement_rate",
    "range_low",
    "range_high",
    "sample_size",
    "cohens_kappa",
    "error_direction",
    "monthly_volume",
    "monthly_mis_scored",
    "additional_reviews_needed",
    "drift_detected",
    "drift_baseline",
    "drift_recent",
  ];

  const rows = portfolio.questions.map(({ question, summary, drift, recommendation }) => [
    question.code,
    question.text,
    question.category,
    recommendation.verdict,
    recommendation.headline,
    summary.agreementRate.toFixed(4),
    summary.interval.low.toFixed(4),
    summary.interval.high.toFixed(4),
    String(summary.sampleSize),
    summary.kappa === null ? "" : summary.kappa.toFixed(4),
    recommendation.biasDirection,
    String(question.monthlyVolume),
    String(recommendation.monthlyMisScored),
    String(recommendation.additionalSamplesNeeded),
    drift.drifting ? "yes" : "no",
    drift.baselineRate.toFixed(4),
    drift.recentRate.toFixed(4),
  ]);

  const csv = [header, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
  const date = new Date(portfolio.generatedAt).toISOString().slice(0, 10);

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="scoretrust-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Quote every cell and neutralise leading characters that spreadsheet software
 * treats as the start of a formula. A question worded "=total or better?" should
 * never execute when the file is opened.
 */
function escapeCell(value: string): string {
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${guarded.replace(/"/g, '""')}"`;
}
