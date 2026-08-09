import { buildAgentPortfolio } from "@/lib/analysis";
import { Shell } from "@/components/Shell";
import { pct } from "@/lib/stats/recommend";

export const dynamic = "force-dynamic";

export default function AgentsPage() {
  const agents = buildAgentPortfolio();

  if (agents.length === 0) {
    return (
      <Shell active="agents">
        <section className="py-20">
          <h1
            className="text-3xl font-bold tracking-tight"
            style={{ fontFamily: "var(--font-display)" }}
          >
            No reviews yet
          </h1>
          <p className="mt-4 max-w-xl text-[15px] text-muted">
            Agent agreement appears once calls have been scored by both the AI and a human.
            Run <code className="tabular text-ink">npm run seed</code> to load sample data.
          </p>
        </section>
      </Shell>
    );
  }

  const teams = new Map<string, { total: number; matches: number }>();
  for (const agent of agents) {
    const bucket = teams.get(agent.team) ?? { total: 0, matches: 0 };
    bucket.total += agent.sampleSize;
    bucket.matches += agent.sampleSize * agent.agreementRate;
    teams.set(agent.team, bucket);
  }

  return (
    <Shell active="agents">
      <section className="border-b border-rule py-10">
        <h1
          className="max-w-2xl text-3xl leading-[1.15] font-bold tracking-tight sm:text-[2.4rem]"
          style={{ fontFamily: "var(--font-display)" }}
        >
          Where the AI and your reviewers disagree most.
        </h1>
        <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-muted">
          Pooled across every scorecard question. A low figure here does not mean the agent
          performs badly — it means the AI reads their calls differently to a human, which is a
          scoring problem before it is a coaching one.
        </p>

        <div className="mt-8 flex flex-wrap gap-x-10 gap-y-4">
          {[...teams].map(([team, stats]) => (
            <div key={team} className="flex flex-col gap-1">
              <span className="tabular text-xl leading-none font-medium">
                {pct(stats.total > 0 ? stats.matches / stats.total : 0)}
              </span>
              <span className="eyebrow">{team}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="py-10">
        <h2 className="eyebrow">Lowest agreement first</h2>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[36rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-rule-strong text-left">
                <th className="eyebrow py-2 font-normal">Agent</th>
                <th className="eyebrow py-2 font-normal">Team</th>
                <th className="eyebrow py-2 text-right font-normal">Reviews</th>
                <th className="eyebrow py-2 text-right font-normal">Agreement</th>
                <th className="eyebrow py-2 text-right font-normal">Range</th>
                <th className="eyebrow py-2 text-right font-normal">Direction</th>
              </tr>
            </thead>
            <tbody>
              {agents.map((agent) => (
                <tr key={agent.agentId} className="border-b border-rule">
                  <td className="py-2.5 font-medium">{agent.agentName}</td>
                  <td className="py-2.5 text-muted">{agent.team}</td>
                  <td className="tabular py-2.5 text-right text-muted">
                    {agent.sampleSize.toLocaleString()}
                  </td>
                  <td className="tabular py-2.5 text-right font-medium">
                    {pct(agent.agreementRate)}
                  </td>
                  <td className="tabular py-2.5 text-right text-xs text-faint">
                    {pct(agent.low)}–{pct(agent.high)}
                  </td>
                  <td className="tabular py-2.5 text-right text-xs text-muted">
                    {Math.abs(agent.meanSignedError) < 0.01
                      ? "even"
                      : agent.meanSignedError > 0
                        ? "AI scores high"
                        : "AI scores low"}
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
