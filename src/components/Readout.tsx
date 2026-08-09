/**
 * A single measured value. The number leads, the label explains, and a note
 * carries the caveat — in that order, because that is the order it is read.
 */
export function Readout({
  value,
  label,
  note,
  tone = "ink",
}: {
  value: string;
  label: string;
  note?: string;
  tone?: "ink" | "cleared" | "review" | "quarantine";
}) {
  const colour = {
    ink: "text-ink",
    cleared: "text-cleared",
    review: "text-review",
    quarantine: "text-quarantine",
  }[tone];

  return (
    <div className="flex flex-col gap-1">
      <span className={`tabular text-[1.75rem] leading-none font-medium ${colour}`}>{value}</span>
      <span className="eyebrow">{label}</span>
      {note && <span className="text-xs leading-snug text-muted">{note}</span>}
    </div>
  );
}
