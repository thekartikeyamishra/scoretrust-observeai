import type { RollingPoint } from "@/lib/stats/drift";

/**
 * Rolling agreement over time.
 *
 * Drawn by hand in SVG rather than pulled from a charting library: it is about
 * eighty lines, it ships no client JavaScript, and it lets the uncertainty band
 * sit behind the line where it belongs. A chart of point estimates alone would
 * repeat exactly the mistake this product exists to correct.
 *
 * Windows with no human reviews are gaps, not zeroes. Drawing them at the
 * bottom of the axis would invent a collapse that never happened.
 */

const WIDTH = 720;
const HEIGHT = 240;
const PADDING = { top: 16, right: 16, bottom: 30, left: 42 };

const Y_MIN = 0.5;
const Y_MAX = 1;

export interface ControlChartProps {
  series: RollingPoint[];
  autoSubmitFloor: number;
  quarantineFloor: number;
}

export function ControlChart({
  series,
  autoSubmitFloor,
  quarantineFloor,
}: ControlChartProps) {
  const plotWidth = WIDTH - PADDING.left - PADDING.right;
  const plotHeight = HEIGHT - PADDING.top - PADDING.bottom;

  const x = (index: number) =>
    PADDING.left + (series.length <= 1 ? plotWidth / 2 : (index / (series.length - 1)) * plotWidth);

  const y = (value: number) => {
    const clamped = Math.min(Y_MAX, Math.max(Y_MIN, value));
    return PADDING.top + (1 - (clamped - Y_MIN) / (Y_MAX - Y_MIN)) * plotHeight;
  };

  const populated = series
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => point.sampleSize > 0);

  if (populated.length === 0) {
    return (
      <p className="border border-rule bg-surface p-6 text-sm text-muted">
        No human reviews landed in this period, so there is nothing to chart yet.
      </p>
    );
  }

  const linePath = populated
    .map(({ point, index }, order) => `${order === 0 ? "M" : "L"}${x(index)},${y(point.agreementRate)}`)
    .join(" ");

  const areaPath = [
    ...populated.map(
      ({ point, index }, order) => `${order === 0 ? "M" : "L"}${x(index)},${y(point.high)}`,
    ),
    ...[...populated].reverse().map(({ point, index }) => `L${x(index)},${y(point.low)}`),
    "Z",
  ].join(" ");

  const gridValues = [0.6, 0.7, 0.8, 0.9, 1];

  return (
    <figure className="border border-rule bg-surface">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Rolling agreement across ${series.length} windows, ending at ${(
          populated.at(-1)!.point.agreementRate * 100
        ).toFixed(1)} percent.`}
      >
        {gridValues.map((value) => (
          <g key={value}>
            <line
              x1={PADDING.left}
              x2={WIDTH - PADDING.right}
              y1={y(value)}
              y2={y(value)}
              stroke="var(--color-rule)"
              strokeWidth={1}
            />
            <text
              x={PADDING.left - 8}
              y={y(value) + 4}
              textAnchor="end"
              fontSize={11}
              fill="var(--color-faint)"
              fontFamily="var(--font-mono)"
            >
              {(value * 100).toFixed(0)}
            </text>
          </g>
        ))}

        {/* The bar each question is judged against. */}
        <line
          x1={PADDING.left}
          x2={WIDTH - PADDING.right}
          y1={y(autoSubmitFloor)}
          y2={y(autoSubmitFloor)}
          stroke="var(--color-cleared)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />
        <line
          x1={PADDING.left}
          x2={WIDTH - PADDING.right}
          y1={y(quarantineFloor)}
          y2={y(quarantineFloor)}
          stroke="var(--color-quarantine)"
          strokeWidth={1.5}
          strokeDasharray="2 4"
        />

        <path d={areaPath} fill="var(--color-ink)" fillOpacity={0.1} />
        <path
          d={linePath}
          fill="none"
          stroke="var(--color-ink)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {populated.map(({ point, index }) => (
          <circle
            key={point.timestamp}
            cx={x(index)}
            cy={y(point.agreementRate)}
            r={3}
            fill="var(--color-surface)"
            stroke="var(--color-ink)"
            strokeWidth={1.5}
          />
        ))}

        <text
          x={PADDING.left}
          y={HEIGHT - 8}
          fontSize={11}
          fill="var(--color-faint)"
          fontFamily="var(--font-mono)"
        >
          {formatDate(series[0]!.timestamp)}
        </text>
        <text
          x={WIDTH - PADDING.right}
          y={HEIGHT - 8}
          textAnchor="end"
          fontSize={11}
          fill="var(--color-faint)"
          fontFamily="var(--font-mono)"
        >
          {formatDate(series.at(-1)!.timestamp)}
        </text>
      </svg>

      <figcaption className="flex flex-wrap gap-x-5 gap-y-1 border-t border-rule px-4 py-2 text-[11px] text-muted">
        <span>Line: agreement in a rolling 14-day window</span>
        <span>Shaded: 95% confidence range</span>
        <span className="text-cleared">Dashed: auto-submit bar</span>
        <span className="text-quarantine">Dotted: quarantine floor</span>
      </figcaption>
    </figure>
  );
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}
