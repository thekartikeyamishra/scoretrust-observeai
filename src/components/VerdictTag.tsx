import { VERDICT_LABEL, type Verdict } from "@/lib/stats/recommend";

const TONE: Record<Verdict, string> = {
  cleared: "bg-cleared-wash text-cleared border-cleared/30",
  review: "bg-review-wash text-review border-review/30",
  quarantine: "bg-quarantine-wash text-quarantine border-quarantine/30",
  insufficient: "bg-unknown-wash text-unknown border-unknown/30",
};

export function VerdictTag({ verdict }: { verdict: Verdict }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center border px-2 py-[3px] text-[11px] font-semibold tracking-wide whitespace-nowrap ${TONE[verdict]}`}
      style={{ fontFamily: "var(--font-display)" }}
    >
      {VERDICT_LABEL[verdict]}
    </span>
  );
}
