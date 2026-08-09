import { LoginForm } from "@/components/LoginForm";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;

  // Only accept same-site paths, so `?next=` cannot bounce anyone off-site.
  const requested = params.next ?? "/";
  const next = requested.startsWith("/") && !requested.startsWith("//") ? requested : "/";

  const usingDefaults = !env().AUTH_PASSWORD_HASH;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-center px-5 py-16 sm:px-8">
      <span className="eyebrow">Auto QA · Trust layer</span>
      <h1
        className="mt-2 text-4xl leading-none font-bold tracking-tight"
        style={{ fontFamily: "var(--font-display)" }}
      >
        ScoreTrust
      </h1>
      <p className="mt-4 max-w-md text-[15px] leading-relaxed text-muted">
        Measures how closely AI quality scores match human ones, question by question, and says
        which questions are safe to submit without a reviewer.
      </p>

      <div className="mt-10">
        <LoginForm next={next} />
      </div>

      {usingDefaults && (
        <p className="mt-8 max-w-sm border-l-2 border-review pl-3 text-xs leading-relaxed text-muted">
          No password is configured, so the development default is active: sign in as{" "}
          <code className="tabular text-ink">admin</code> /{" "}
          <code className="tabular text-ink">scoretrust-dev</code>. Run{" "}
          <code className="tabular text-ink">npm run reset -- --password &quot;…&quot;</code> to set
          a real one. The app refuses to start in production without it.
        </p>
      )}
    </div>
  );
}
