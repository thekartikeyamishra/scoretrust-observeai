import Link from "next/link";

/** Page chrome. Deliberately thin — the data is the interface. */
export function Shell({
  children,
  active,
}: {
  children: React.ReactNode;
  active: "scorecard" | "agents";
}) {
  const tab = (href: string, key: "scorecard" | "agents", label: string) => (
    <Link
      href={href}
      className={`border-b-2 pb-2 text-sm transition-colors ${
        active === key
          ? "border-ink font-semibold text-ink"
          : "border-transparent text-muted hover:text-ink"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pb-24 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-rule pt-8 pb-3 sm:pt-12">
        <div className="flex items-end gap-6">
          <Link href="/" className="flex flex-col gap-1">
            <span className="eyebrow">Auto QA · Trust layer</span>
            <span
              className="text-2xl leading-none font-bold tracking-tight"
              style={{ fontFamily: "var(--font-display)" }}
            >
              ScoreTrust
            </span>
          </Link>
          <nav className="flex gap-5">
            {tab("/", "scorecard", "Scorecard")}
            {tab("/agents", "agents", "Agents")}
          </nav>
        </div>
        <form action="/api/auth/logout" method="post">
          <button
            type="submit"
            className="text-xs text-muted underline-offset-4 hover:text-ink hover:underline"
          >
            Sign out
          </button>
        </form>
      </header>
      <main>{children}</main>
    </div>
  );
}
