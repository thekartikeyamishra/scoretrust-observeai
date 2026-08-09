import Link from "next/link";
import { buildPortfolio } from "@/lib/analysis";
import { BandScale, ConfidenceBand } from "@/components/ConfidenceBand";
import { Readout } from "@/components/Readout";
import { Shell } from "@/components/Shell";
import { VerdictTag } from "@/components/VerdictTag";
import { pct } from "@/lib/stats/recommend";

export const dynamic = "force-dynamic";

export default function ScorecardPage() {
  const portfolio = buildPortfolio();

  if (portfolio.questions.length === 0) return <EmptyState />;

  const { counts, coverage, thresholds } = portfolio;

  return (
    <Shell active="scorecard">
      <section className="border-b border-rule py-10">
        <h1
          className="max-w-2xl text-3xl leading-[1.15] font-bold tracking-tight sm:text-[2.6rem]"
          style={{ fontFamily: "var(--font-display)" }}
        >
          {counts.cleared} of {portfolio.questions.length} questions are safe to auto-submit.
        </h1>
        <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">
          Each question below is scored twice — once by the AI, once by a human reviewer.
          The bar shows how often those two agree, and how much the sample can be trusted.
          Decisions use the low end of that range, never the headline number.
        </p>

        <div className="mt-9 grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-4">
          <Readout
            value={coverage.doubleScored.toLocaleString()}
            label="Double-scored calls"
            note={`out of ${coverage.autoEvaluations.toLocaleString()} the AI scored`}
          />
          <Readout
            value={pct(portfolio.automationReadyShare)}
            label="Volume cleared"
            note="share of monthly evaluations on cleared questions"
            tone="cleared"
          />
          <Readout
            value={portfolio.exposedMonthly.toLocaleString()}
            label="Mis-scored monthly"
            note="evaluations submitted on questions not yet cleared"
            tone={portfolio.exposedMonthly > 0 ? "review" : "ink"}
          />
          <Readout
            value={String(counts.quarantine)}
            label="Quarantined"
            note="questions the AI should stop scoring"
            tone={counts.quarantine > 0 ? "quarantine" : "ink"}
          />
        </div>
      </section>

      <section className="py-10">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="eyebrow">Ranked by risk</h2>
          <span className="text-xs text-muted">
            Cleared at {pct(thresholds.autoSubmitFloor)} · quarantined below{" "}
            {pct(thresholds.quarantineFloor)}
          </span>
        </div>

        {/* Header row doubles as the axis legend for every band beneath it. */}
        <div className="mt-5 hidden grid-cols-[3rem_1fr_15rem_5.5rem_9rem] items-end gap-4 border-b border-rule-strong pb-2 lg:grid">
          <span className="eyebrow">ID</span>
          <span className="eyebrow">Question</span>
          <BandScale
            autoSubmitFloor={thresholds.autoSubmitFloor}
            quarantineFloor={thresholds.quarantineFloor}
          />
          <span className="eyebrow text-right">Reviews</span>
          <span className="eyebrow">Verdict</span>
        </div>

        <ol>
          {portfolio.questions.map(({ question, summary, recommendation }) => (
            <li key={question.id} className="border-b border-rule">
              <Link
                href={`/questions/${question.id}`}
                className="grid grid-cols-1 gap-x-4 gap-y-3 py-5 transition-colors hover:bg-surface lg:grid-cols-[3rem_1fr_15rem_5.5rem_9rem] lg:items-center"
              >
                <span className="tabular text-sm font-medium text-muted">{question.code}</span>

                <div className="min-w-0">
                  <p className="text-[15px] leading-snug font-medium">{question.text}</p>
                  <p className="mt-1 text-xs text-muted">
                    {question.category} · {question.monthlyVolume.toLocaleString()} evaluations a
                    month
                    {recommendation.biasDirection !== "balanced" && (
                      <> · AI scores {recommendation.biasDirection === "lenient" ? "high" : "low"}</>
                    )}
                  </p>
                </div>

                <div className="flex flex-col gap-1">
                  <ConfidenceBand
                    rate={summary.agreementRate}
                    low={summary.interval.low}
                    high={summary.interval.high}
                    verdict={recommendation.verdict}
                    autoSubmitFloor={thresholds.autoSubmitFloor}
                    quarantineFloor={thresholds.quarantineFloor}
                  />
                  <span className="tabular text-xs text-muted">
                    {pct(summary.agreementRate)}{" "}
                    <span className="text-faint">
                      ({pct(summary.interval.low)}–{pct(summary.interval.high)})
                    </span>
                  </span>
                </div>

                <span className="tabular text-sm text-muted lg:text-right">
                  {summary.sampleSize.toLocaleString()}
                </span>

                <div className="flex items-center gap-3 lg:block">
                  <VerdictTag verdict={recommendation.verdict} />
                  <p className="mt-1 text-xs leading-snug text-muted">
                    {recommendation.headline}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ol>

        <p className="mt-6 text-xs text-muted">
          Open a question to see how agreement moved over time and whether the gap is
          concentrated in one team.
        </p>
      </section>
    </Shell>
  );
}

function EmptyState() {
  return (
    <Shell active="scorecard">
      <section className="py-20">
        <h1
          className="text-3xl font-bold tracking-tight"
          style={{ fontFamily: "var(--font-display)" }}
        >
          No evaluations yet
        </h1>
        <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
          ScoreTrust compares AI scores against human ones, so it needs both before it can
          say anything. Load the sample contact centre to see how it works:
        </p>
        <pre className="tabular mt-5 inline-block border border-rule bg-surface px-4 py-3 text-sm">
          npm run seed
        </pre>
        <p className="mt-5 max-w-xl text-sm text-muted">
          To connect a real tenant instead, point your Observe.AI webhook at{" "}
          <code className="tabular text-ink">/api/webhooks/observe</code> and run a backfill
          with <code className="tabular text-ink">POST /api/sync</code>.
        </p>
      </section>
    </Shell>
  );
}
