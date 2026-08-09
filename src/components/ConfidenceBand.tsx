import type { Verdict } from "@/lib/stats/recommend";

/**
 * The confidence band.
 *
 * A single agreement percentage is the number that gets QA programmes into
 * trouble: 96% on 25 reviewed calls and 96% on 2,500 are the same figure and
 * completely different facts. This draws the interval instead, so thin evidence
 * looks thin.
 *
 * The scale starts at 50% rather than 0%. Below coin-flip agreement the exact
 * value stops mattering — the question is broken either way — and the extra
 * range would compress the 85–100% region where every real decision is made.
 */

const DOMAIN_MIN = 0.5;
const DOMAIN_MAX = 1;

const TONE: Record<Verdict, { bar: string; tick: string }> = {
  cleared: { bar: "bg-cleared/25", tick: "bg-cleared" },
  review: { bar: "bg-review/25", tick: "bg-review" },
  quarantine: { bar: "bg-quarantine/25", tick: "bg-quarantine" },
  insufficient: { bar: "bg-unknown/25", tick: "bg-unknown" },
};

function position(value: number): number {
  const clamped = Math.min(DOMAIN_MAX, Math.max(DOMAIN_MIN, value));
  return ((clamped - DOMAIN_MIN) / (DOMAIN_MAX - DOMAIN_MIN)) * 100;
}

export interface ConfidenceBandProps {
  rate: number;
  low: number;
  high: number;
  verdict: Verdict;
  autoSubmitFloor: number;
  quarantineFloor: number;
  /** Hides threshold markers where several bands sit in a dense list. */
  showThresholds?: boolean;
  animate?: boolean;
}

export function ConfidenceBand({
  rate,
  low,
  high,
  verdict,
  autoSubmitFloor,
  quarantineFloor,
  showThresholds = true,
  animate = true,
}: ConfidenceBandProps) {
  const left = position(low);
  const right = position(high);
  const width = Math.max(right - left, 0.8); // keep hairline bands visible
  const tone = TONE[verdict];

  const label =
    `Agreement ${(rate * 100).toFixed(1)} percent, ` +
    `plausible range ${(low * 100).toFixed(1)} to ${(high * 100).toFixed(1)} percent.`;

  return (
    <div
      className="relative h-6 w-full select-none"
      role="img"
      aria-label={label}
      title={label}
    >
      {/* Track */}
      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-rule" />

      {/* Thresholds: the two lines every verdict is measured against. */}
      {showThresholds && (
        <>
          <Threshold at={quarantineFloor} dashed />
          <Threshold at={autoSubmitFloor} />
        </>
      )}

      {/* The interval itself. */}
      <div
        className={`absolute top-1/2 h-3 -translate-y-1/2 rounded-[1px] ${tone.bar} ${
          animate ? "band-in" : ""
        }`}
        style={{ left: `${left}%`, width: `${width}%` }}
      />

      {/* Point estimate. */}
      <div
        className={`absolute top-1/2 h-4 w-[2px] -translate-x-1/2 -translate-y-1/2 ${tone.tick}`}
        style={{ left: `${position(rate)}%` }}
      />

      {/* Values below the floor are clamped; mark that they run off-scale. */}
      {low < DOMAIN_MIN && (
        <span className="absolute left-0 top-1/2 -translate-y-1/2 text-[10px] leading-none text-faint">
          ◂
        </span>
      )}
    </div>
  );
}

function Threshold({ at, dashed = false }: { at: number; dashed?: boolean }) {
  return (
    <div
      className="absolute top-0 h-full w-px"
      style={{
        left: `${position(at)}%`,
        backgroundImage: `linear-gradient(to bottom, var(--color-rule-strong) 0 ${
          dashed ? "3px" : "100%"
        }, transparent ${dashed ? "3px 6px" : "100%"})`,
        backgroundSize: dashed ? "1px 6px" : "1px 100%",
      }}
    />
  );
}

/** Axis labels for the band scale. Rendered once per table, not per row. */
export function BandScale({
  autoSubmitFloor,
  quarantineFloor,
}: {
  autoSubmitFloor: number;
  quarantineFloor: number;
}) {
  return (
    <div className="relative h-4 w-full">
      <span className="absolute left-0 text-[10px] text-faint tabular">50%</span>
      <span
        className="absolute -translate-x-1/2 text-[10px] text-faint tabular"
        style={{ left: `${position(quarantineFloor)}%` }}
      >
        {(quarantineFloor * 100).toFixed(0)}%
      </span>
      <span
        className="absolute -translate-x-1/2 text-[10px] text-faint tabular"
        style={{ left: `${position(autoSubmitFloor)}%` }}
      >
        {(autoSubmitFloor * 100).toFixed(0)}%
      </span>
      <span className="absolute right-0 text-[10px] text-faint tabular">100%</span>
    </div>
  );
}
