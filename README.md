# ScoreTrust

**An Auto QA trust layer.** It compares AI quality scores against human ones, question by question, and answers the one thing a QA lead needs to know before widening automation:

> Which scorecard questions can the AI submit on its own — and which ones will lose us the agents' trust if we let it?

---

## The problem

Automated QA platforms score 100% of calls. The hard part is not scoring — it is knowing which of those scores to act on.

A typical scorecard mixes questions the AI handles almost perfectly ("was the recording disclosure read?") with questions it handles poorly ("was the empathy appropriate to the situation?"). Both arrive in the same report, rendered with the same confidence. So teams do one of two things:

- **Automate everything**, and quietly submit thousands of wrong evaluations a month on the subjective questions. Agents notice, disputes climb, and confidence in the whole programme goes with it.
- **Automate nothing**, and pay for a platform that scores every call while humans re-score them anyway.

The missing piece is a per-question measure of whether the AI and a human actually agree, held to a standard that survives contact with a statistician.

## What this does

For every question, ScoreTrust finds the calls scored **both** by the AI and by a human reviewer, and reports:

| Measure | Why it is here |
|---|---|
| Agreement rate, with a **Wilson confidence interval** | 96% on 25 calls and 96% on 2,500 are the same number and entirely different facts |
| **Cohen's kappa** | On a question 97% of calls pass, a scorer that always says "pass" looks 97% accurate while carrying no information |
| **Error direction** | An AI that is too generous and one that is too harsh fail in opposite ways and need opposite fixes |
| **Drift**, via a two-proportion z-test | Agreement decays quietly after a script change or a new agent cohort |
| **Per-agent agreement** | A question can look healthy overall while the AI systematically misreads one team |

It then issues one instruction per question — **cleared**, **needs review**, **quarantine**, or **not enough data** — and estimates how many evaluations a month are being mis-scored at current volume.

### The one opinion worth arguing with

**Verdicts use the lower bound of the confidence interval, never the point estimate.**

A question at 96% agreement on 25 reviewed calls has a lower bound near 80%. That is not ready for auto-submit, and treating it as ready is precisely how QA programmes lose credibility. The dashboard draws the interval as a band rather than printing a number, so thin evidence *looks* thin.

---

## Quick start

Requires **Node 22.5 or newer** (for the built-in SQLite module). No database server, no native compilation, no Docker needed.

```bash
npm install
npm run seed        # loads a synthetic contact centre — no credentials required
npm run dev         # http://localhost:3000
```

Sign in with `admin` / `scoretrust-dev`.

On Windows PowerShell the commands are identical.

### What the sample data shows

The seeded tenant is a collections contact centre with 7,200 calls over 90 days, 582 of them double-scored. It is generated from a fixed seed, so these figures are reproducible:

```
Q09  Quarantine        68.7%  [64.8% - 72.4%]   n= 582  Overall call handling
Q05  Quarantine        71.8%  [68.0% - 75.3%]   n= 582  Demonstrated empathy appropriately
Q08  Needs review      91.6%  [89.0% - 93.6%]   n= 582  Confirmed clear next steps      ← drifting
Q04  Needs review      81.1%  [77.7% - 84.1%]   n= 582  Acknowledged stated hardship
Q06  Needs review      87.6%  [84.7% - 90.1%]   n= 582  Offered a qualifying payment plan
Q10  Not enough data   85.7%  [68.5% - 94.3%]   n=  28  Selected the correct disposition
Q02  Cleared           96.2%  [94.3% - 97.5%]   n= 582  Verified customer identity
Q07  Cleared           97.8%  [96.2% - 98.7%]   n= 582  Avoided prohibited language
Q01  Cleared           98.5%  [97.1% - 99.2%]   n= 582  Read the mini-Miranda disclosure
Q03  Cleared           98.6%  [97.3% - 99.3%]   n= 582  Stated the recording notice
```

Q08 is the interesting one. Overall agreement of 91.6% looks acceptable, but the recent window has fallen from **94.2% to 81.4%** (p ≈ 7.5 × 10⁻⁶). A lifetime average would have hidden that for months.

---

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run seed` | Load sample data (`-- --fresh` wipes first) |
| `npm test` | 64 unit tests |
| `npm run typecheck` | Strict TypeScript, no emit |
| `npm run build` | Production build |
| `npm start` | Production server |
| `npm run reset -- --password "…"` | Generate a password hash and fresh secrets |

## Going to production

The app **refuses to start** in production without real credentials. Generate them:

```bash
npm run reset -- --password "your-password"
```

Paste the output into `.env.local`, and set the webhook secret on the Observe.AI side to match.

```
AUTH_PASSWORD_HASH=scrypt.…
SESSION_SECRET=…
OBSERVE_WEBHOOK_SECRET=…
OBSERVE_MODE=live
OBSERVE_API_TOKEN=…
```

---

## Connecting a real tenant

See **[docs/INTEGRATION.md](docs/INTEGRATION.md)**. In short:

1. Point an Observe.AI webhook at `POST /api/webhooks/observe` for evaluation events.
2. Backfill history with `POST /api/sync` (`{"days": 90}`).
3. Read verdicts from the dashboard, `GET /api/metrics` (JSON), or `GET /api/export` (CSV).

**One honest caveat.** Observe.AI does not publish open API documentation, so the endpoint path and field names in `src/lib/observe/client.ts` and `src/lib/observe/types.ts` reflect the conventional shape of evaluation APIs rather than a contract I have tested against a live tenant. They are isolated in those two files precisely so a tenant-specific correction is a small edit and not a rewrite. Everything downstream — the statistics, the verdicts, the interface — is independent of them and is fully tested.

## Security

| Concern | Approach |
|---|---|
| Webhook authenticity | HMAC-SHA256 over `timestamp.rawBody`, constant-time comparison, 5-minute freshness window |
| Replay | Delivery IDs recorded and rejected on repeat; pruned after 24 hours |
| Passwords | scrypt via `node:crypto`, constant-time verification, identical error for wrong username and wrong password |
| Sessions | Signed JWT in an `httpOnly`, `sameSite=lax` cookie; `secure` in production |
| Brute force | 10 sign-in attempts per 15 minutes per IP |
| Injection | Every query parameterised; CSV cells quoted and formula-prefixes neutralised |
| Headers | Strict CSP, HSTS, `X-Frame-Options: DENY`, `nosniff` |
| Logging | Structured JSON with counts and identifiers only — never conversation content |

Two limits worth stating plainly: the rate limiter is in-process, so behind a load balancer it becomes per-instance; and the session model is a single operator account, which is right for a focused tool and wrong for a multi-team deployment.

## Design notes

**Why no ORM or database server.** Node 22 ships SQLite. That removes native compilation, a postinstall binary download, and a running service — which is the difference between a reviewer trying this in five minutes and closing the tab. All SQL is confined to `src/lib/store/repository.ts`, so Postgres is a driver swap.

**Why the charts are hand-written SVG.** About eighty lines, no client JavaScript, and the uncertainty band sits behind the line where it belongs. A charting library would have shipped 40 kB to draw point estimates — repeating the exact mistake this product exists to correct.

**Why the statistics are dependency-free.** They are the product. They are pure functions with 64 tests checked against textbook values, so the claims the dashboard makes are auditable rather than asserted.

## Layout

```
src/
├─ lib/
│  ├─ stats/          agreement, drift, verdicts — pure, tested, no dependencies
│  ├─ observe/        the vendor boundary: types, client, signature, mock tenant
│  ├─ store/          SQLite connection and every SQL query
│  ├─ analysis.ts     joins storage to statistics
│  ├─ auth.ts         scrypt passwords          session.ts  edge-safe tokens
│  └─ ingest.ts       shared by webhooks and backfill
├─ components/        ConfidenceBand, ControlChart, VerdictTag, Readout, Shell
└─ app/               dashboard, question detail, agents, login, API routes
tests/                64 unit tests
docs/                 architecture, integration, pitch notes
```

## Licence

MIT.
