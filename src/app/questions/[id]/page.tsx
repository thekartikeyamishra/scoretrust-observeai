import Link from "next/link";
import { notFound } from "next/navigation";
import { buildQuestionDetail, thresholds } from "@/lib/analysis";
import { ConfidenceBand } from "@/components/ConfidenceBand";
import { ControlChart } from "@/components/ControlChart";
import { Readout } from "@/components/Readout";
import { Shell } from "@/components/Shell";
import { VerdictTag } from "@/components/VerdictTag";
import { pct } from "@/lib/stats/recommend";

export const dynamic = "force-dynamic";

export default async function QuestionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = buildQuestionDetail(id);
  if (!detail) notFound();

  const { question, summary, drift, recommendation, series, agents } = detail;
  const limits = thresholds();

  return (
    <Shell active="scorecard">
      <section className="border-b border-rule py-10">
        <Link href="/" className="text-xs text-muted underline-offset-4 hover:underline">
          ← All questions
        </Link>

        <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <span className="eyebrow">
              {question.code} · {question.category}
            </span>
            <h1
              className="mt-2 text-2xl leading-tight font-bold tracking-tight sm:text-3xl"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {question.text}
            </h1>
          </div>
          <VerdictTag verdict={recommendation.verdict} />
        </div>

        <p className="mt-5 max-w-3xl border-l-2 border-rule-strong pl-4 text-[15px] leading-relaxed">
          <strong className="font-semibold">{recommendation.headline}.</strong>{" "}
          <span className="text-muted">{recommendation.reason}</span>
        </p>

        <div className="mt-8 max-w-2xl">
          <ConfidenceBand
            rate={summary.agreementRate}
            low={summary.interval.low}
            high={summary.interval.high}
            verdict={recommendation.verdict}
            autoSubmitFloor={limits.autoSubmitFloor}
            quarantineFloor={limits.quarantineFloor}
          />
          <p className="tabular mt-2 text-xs text-muted">
            {pct(summary.agreementRate)} agreement · plausible range{" "}
            {pct(summary.interval.low)}–{pct(summary.interval.high)}
          </p>
        </div>

        <div className="mt-9 grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-4">
          <Readout
            value={summary.sampleSize.toLocaleString()}
            label="Double-scored"
            note={
              recommendation.additionalSamplesNeeded > 0
                ? `${recommendation.additionalSamplesNeeded} more needed`
                : "sample is adequate"
            }
          />
          <Readout
            value={summary.kappa === null ? "—" : summary.kappa.toFixed(2)}
            label="Cohen's kappa"
            note={kappaNote(summary.kappa)}
          />
          <Readout
            value={biasValue(recommendation.biasDirection, summary.lenientRate, summary.strictRate)}
            label="Error direction"
            note={biasNote(recommendation.biasDirection)}
          />
          <Readout
            value={recommendation.monthlyMisScored.toLocaleString()}
            label="Mis-scored monthly"
            note={`of ${question.monthlyVolume.toLocaleString()} evaluations`}
            tone={recommendation.verdict === "cleared" ? "ink" : "review"}
          />
        </div>
      </section>

      <section className="border-b border-rule py-10">
        <h2 className="eyebrow">Agreement over time</h2>
        <p className="mt-2 mb-5 max-w-2xl text-sm text-muted">
          {drift.drifting
            ? `Agreement fell from ${pct(drift.baselineRate)} to ${pct(drift.recentRate)} in the most recent window. A gap this large on these sample sizes would appear by chance about ${(drift.pValue * 100).toFixed(2)}% of the time.`
            : `No material change detected. The recent window sits at ${pct(drift.recentRate)} against a ${pct(drift.baselineRate)} baseline.`}
        </p>
        <ControlChart
          series={series}
          autoSubmitFloor={limits.autoSubmitFloor}
          quarantineFloor={limits.quarantineFloor}
        />
      </section>

      <section className="py-10">
        <h2 className="eyebrow">By agent</h2>
        <p className="mt-2 mb-5 max-w-2xl text-sm text-muted">
          A question can look healthy overall while the AI consistently misreads one group.
          Lowest agreement first.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-rule-strong text-left">
                <th className="eyebrow py-2 font-normal">Agent</th>
                <th className="eyebrow py-2 font-normal">Team</th>
                <th className="eyebrow py-2 text-right font-normal">Reviews</th>
                <th className="eyebrow py-2 text-right font-normal">Agreement</th>
                <th className="eyebrow py-2 text-right font-normal">Range</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((agent) => (
                <tr key={agent.agentId} className="border-b border-rule">
                  <td className="py-2.5 font-medium">{agent.agentName}</td>
                  <td className="py-2.5 text-muted">{agent.team}</td>
                  <td className="tabular py-2.5 text-right text-muted">{agent.sampleSize}</td>
                  <td className="tabular py-2.5 text-right font-medium">
                    {pct(agent.agreementRate)}
                  </td>
                  <td className="tabular py-2.5 text-right text-xs text-faint">
                    {pct(agent.low)}–{pct(agent.high)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Shell>
  );
}

function kappaNote(kappa: number | null): string {
  if (kappa === null) return "undefined — one answer dominates";
  if (kappa >= 0.8) return "strong beyond chance";
  if (kappa >= 0.6) return "moderate beyond chance";
  if (kappa >= 0.4) return "weak beyond chance";
  return "little better than guessing";
}

function biasValue(
  direction: "lenient" | "strict" | "balanced",
  lenient: number,
  strict: number,
): string {
  if (direction === "balanced") return "even";
  return pct(direction === "lenient" ? lenient : strict);
}

function biasNote(direction: "lenient" | "strict" | "balanced"): string {
  if (direction === "lenient") return "AI passes calls a reviewer failed";
  if (direction === "strict") return "AI fails calls a reviewer passed";
  return "errors fall both ways";
}
