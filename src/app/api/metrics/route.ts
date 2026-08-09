import { NextResponse } from "next/server";
import { buildPortfolio } from "@/lib/analysis";
import { recentSyncs } from "@/lib/store/repository";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The whole analysis as JSON.
 *
 * Exists so the verdicts can drive something other than this dashboard —
 * a nightly alert, a BI dashboard, or a gate in a deployment pipeline that
 * refuses to widen auto-submit while a question is quarantined.
 */
export async function GET() {
  const portfolio = buildPortfolio();

  return NextResponse.json(
    {
      generatedAt: new Date(portfolio.generatedAt).toISOString(),
      thresholds: portfolio.thresholds,
      coverage: portfolio.coverage,
      summary: {
        counts: portfolio.counts,
        exposedMonthly: portfolio.exposedMonthly,
        automationReadyShare: portfolio.automationReadyShare,
      },
      questions: portfolio.questions.map(({ question, summary, drift, recommendation }) => ({
        id: question.id,
        code: question.code,
        text: question.text,
        category: question.category,
        kind: question.kind,
        monthlyVolume: question.monthlyVolume,
        verdict: recommendation.verdict,
        headline: recommendation.headline,
        reason: recommendation.reason,
        biasDirection: recommendation.biasDirection,
        monthlyMisScored: recommendation.monthlyMisScored,
        additionalSamplesNeeded: recommendation.additionalSamplesNeeded,
        agreement: {
          rate: summary.agreementRate,
          low: summary.interval.low,
          high: summary.interval.high,
          sampleSize: summary.sampleSize,
          kappa: summary.kappa,
          lenientRate: summary.lenientRate,
          strictRate: summary.strictRate,
        },
        drift: {
          detected: drift.drifting,
          baselineRate: drift.baselineRate,
          recentRate: drift.recentRate,
          pValue: drift.pValue,
        },
      })),
      recentSyncs: recentSyncs(5),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
