<div align="center">

# ScoreTrust

**Which QA questions can your AI score on its own — and which ones will cost you your agents' trust?**

An Auto QA trust layer for contact centres. It compares AI quality scores against human ones, question by question, and turns "should we automate this?" from a judgement call into a measurement.

[![Node](https://img.shields.io/badge/Node-22.5%2B-3c873a)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-15-000000)](https://nextjs.org)
[![Tests](https://img.shields.io/badge/tests-64%20passing-0b6e5f)](#verification)
[![Runtime deps](https://img.shields.io/badge/runtime%20deps-5-0b6e5f)](#why-it-is-built-this-way)
[![Licence](https://img.shields.io/badge/licence-MIT-101a2c)](LICENSE)

</div>

---

## The problem

Automated QA scoring 100% of calls was the hard problem five years ago. It isn't the hard problem now.

The hard problem is that **a single scorecard mixes questions an AI handles almost perfectly with questions it handles badly** — and both arrive in the same report, rendered with the same confidence.

> **"Was the call recording notice read?"**
> Objective, verifiable, cheap to check. AI agreement with human reviewers: **98.6%**

> **"Was the empathy appropriate to the customer's situation?"**
> Subjective, contextual, contested even between two humans. AI agreement: **71.8%**

Those two numbers sit in the same column of the same dashboard, and nothing distinguishes them. So QA teams pick one of two bad options:

| Option | What it costs |
|---|---|
| **Automate everything** | Thousands of wrong evaluations submitted monthly on the subjective questions. Agents notice. Disputes climb. Confidence in the entire QA programme goes with it. |
| **Automate nothing** | You pay for a platform that scores every call, then pay humans to re-score them anyway. |

The missing piece is a **per-question** measure of whether the AI and a human actually agree — held to a standard that survives contact with a statistician.

---

## What ScoreTrust does

It finds every call scored **both** by the AI and by a human reviewer, then reports per question:

| Measure | Why it earns its place |
|---|---|
| **Agreement rate + Wilson confidence interval** | 96% on 25 calls and 96% on 2,500 calls are the same number and completely different facts |
| **Cohen's kappa** | On a question 97% of calls pass, a scorer that always answers "pass" looks 97% accurate while carrying zero information |
| **Error direction** | An AI that is too generous and one that is too harsh fail in opposite ways and need opposite fixes |
| **Drift** (two-proportion z-test) | Agreement decays quietly after a script change, a model update, or a new agent cohort |
| **Per-agent agreement** | A question can look healthy overall while the AI systematically misreads one team |

It then issues **one instruction per question** and estimates the business exposure:

```
Cleared          Safe to auto-submit
Needs review     Use AI suggestions, keep a human on the submit
Quarantine       Stop auto-scoring this question
Not enough data  Review N more calls before deciding
```

### The one opinion worth arguing with

> **Verdicts use the lower bound of the confidence interval, never the point estimate.**

A question at 96% agreement on 25 reviewed calls has a Wilson lower bound near **80%**. That is not ready for auto-submit, and treating it as ready is precisely how QA programmes lose credibility with the agents they score.

The interface follows from this: agreement is drawn as a **band**, not a number — so thin evidence *looks* thin before anyone reads a digit.

```
Q01  Read the mini-Miranda disclosure    |--|          98.5%   Cleared
Q10  Selected the correct disposition    |----------|  85.7%   Not enough data
                                          ^ similar score, completely different confidence
```

---

## What it found in the sample tenant

Seeded from a fixed seed, so these figures are reproducible on your machine: 7,200 calls over 90 days, 582 double-scored.

| ID | Verdict | Agreement | 95% range | n | Question |
|---|---|---|---|---|---|
| Q09 | Quarantine | 68.7% | 64.8 – 72.4 | 582 | Overall call handling |
| Q05 | Quarantine | 71.8% | 68.0 – 75.3 | 582 | Demonstrated empathy appropriately |
| **Q08** | **Review** | **91.6%** | 89.0 – 93.6 | 582 | **Confirmed clear next steps — drifting** |
| Q04 | Review | 81.1% | 77.7 – 84.1 | 582 | Acknowledged stated hardship |
| Q06 | Review | 87.6% | 84.7 – 90.1 | 582 | Offered a qualifying payment plan |
| Q10 | Insufficient | 85.7% | 68.5 – 94.3 | 28 | Selected the correct disposition |
| Q02 | Cleared | 96.2% | 94.3 – 97.5 | 582 | Verified customer identity |
| Q07 | Cleared | 97.8% | 96.2 – 98.7 | 582 | Avoided prohibited language |
| Q01 | Cleared | 98.5% | 97.1 – 99.2 | 582 | Read the mini-Miranda disclosure |
| Q03 | Cleared | 98.6% | 97.3 – 99.3 | 582 | Stated the recording notice |

**Headline exposure: roughly 2,401 evaluations a month are submitted on questions that are not cleared. Only 44.1% of evaluation volume is automation-ready.**

### Q08 is the row that matters

Lifetime agreement of **91.6%** looks perfectly acceptable. Split by time window, it isn't:

```
Baseline (days 15-90)     94.2%    n = 464
Recent   (last 14 days)   81.4%    n = 118
                                   p ~ 7.5e-6
```

A lifetime average would have hidden that for months. This is the whole argument for the product, in one row.

---

## Quick start

Requires **Node 22.5+** (for the built-in SQLite module). No database server, no native compilation, no Docker required.

```bash
npm install
npm run seed        # loads a synthetic contact centre - no credentials needed
npm run dev         # http://localhost:3000
```

Sign in with `admin` / `scoretrust-dev`. Identical commands on Windows PowerShell.

### Commands

| Command | Does |
|---|---|
| `npm run dev` | Development server |
| `npm run seed` | Load sample data (`-- --fresh` wipes first) |
| `npm test` | 64 unit tests |
| `npm run lint` | ESLint |
| `npm run typecheck` | Strict TypeScript |
| `npm run build` | Production build |
| `npm start` | Production server |
| `npm run reset -- --password "..."` | Generate a password hash and fresh secrets |

### Going to production

The app **refuses to start** in production without real credentials, naming each missing value.

```bash
npm run reset -- --password "your-password"
```

Paste the output into `.env.local`, and set the same webhook secret on the platform side.

```env
AUTH_PASSWORD_HASH=scrypt....
SESSION_SECRET=...
OBSERVE_WEBHOOK_SECRET=...
OBSERVE_MODE=live
OBSERVE_API_TOKEN=...
```

---

## How it works

```
Observe.AI --webhook--> /api/webhooks/observe --+
                                                 +--> ingest --> SQLite
Observe.AI --REST-----> /api/sync --------------+                  |
                                                                   v
                                                analysis <-- repository
                                                   |
                    +------------------------------+----------------------+
                    v                              v                      v
             dashboard (SSR)             /api/metrics (JSON)      /api/export (CSV)
```

Four layers, each depending only on the one beneath it. **The statistics layer has no dependencies at all** — not on the database, the framework, or the vendor. Pure functions over arrays of numbers, which is why it carries 64 tests checked against textbook values.

```
src/
├─ lib/
│  ├─ stats/          agreement · drift · verdicts — pure, tested, zero deps
│  ├─ observe/        the vendor boundary: types · client · signature · mock tenant
│  ├─ store/          SQLite connection and every SQL query
│  ├─ analysis.ts     joins storage to statistics
│  ├─ auth.ts         scrypt passwords        session.ts   edge-safe tokens
│  └─ ingest.ts       shared by webhooks and backfill
├─ components/        ConfidenceBand · ControlChart · VerdictTag · Readout · Shell
└─ app/               dashboard · question detail · agents · login · API routes
tests/                64 unit tests
docs/                 ARCHITECTURE.md · INTEGRATION.md
```

### Connecting a real tenant

Full guide in **[docs/INTEGRATION.md](docs/INTEGRATION.md)**. In short:

1. Point a webhook at `POST /api/webhooks/observe` for evaluation events
2. Backfill history with `POST /api/sync` — `{"days": 90}`
3. Read verdicts from the dashboard, `GET /api/metrics` (JSON), or `GET /api/export` (CSV)

> [!IMPORTANT]
> **One honest caveat.** Observe.AI does not publish open API documentation, so the endpoint path and field names in `src/lib/observe/client.ts` and `src/lib/observe/types.ts` reflect the conventional shape of evaluation APIs rather than a contract tested against a live tenant. They are isolated in those two files precisely so a tenant-specific correction is a small edit, not a rewrite. Everything downstream — the statistics, the verdicts, the interface — is independent of them and fully tested.

---

## Security

| Concern | Approach |
|---|---|
| Webhook authenticity | HMAC-SHA256 over `timestamp.rawBody`, constant-time comparison, 5-minute freshness window |
| Replay attacks | Delivery IDs recorded and rejected on repeat; pruned after 24 hours |
| Passwords | scrypt via `node:crypto`, constant-time verification, identical error for wrong username and wrong password |
| Sessions | Signed JWT in an `httpOnly`, `sameSite=lax` cookie; `secure` in production |
| Brute force | 10 sign-in attempts per 15 minutes per IP |
| SQL injection | Every query parameterised |
| CSV injection | Cells quoted, formula prefixes (`= + - @`) neutralised |
| Headers | Strict CSP, HSTS, `X-Frame-Options: DENY`, `nosniff` |
| Logging | Structured JSON with counts and identifiers only — never conversation content |
| Startup safety | Production start refused without real secrets, or if thresholds are contradictory |

---

## Why it is built this way

**Node's built-in SQLite, no ORM.** `node:sqlite` ships with Node 22.5+. No native compilation, no postinstall binary download, no service to run. On Windows, `node-gyp` and ORM engine downloads are the two things most likely to make `npm install` fail on a reviewer's machine — and a tool nobody can start is worth nothing. All SQL lives in one file, so Postgres is a driver swap.

**Hand-written SVG charts.** About eighty lines, zero client JavaScript. A charting library would have shipped ~40 kB to draw point estimates — repeating the exact mistake this product exists to correct.

**Dependency-free statistics.** They *are* the product. Pure functions with 64 tests checked against textbook values, so the claims the dashboard makes are auditable rather than asserted.

**Wilson intervals over the normal approximation.** QA agreement lives near 100%, where the normal approximation produces bounds above 1. At 10 of 10 it claims `[1.0, 1.0]` — infinite confidence from ten observations. Wilson gives `[0.72, 1.0]`, which is the truth.

**Drift as a hypothesis test, not a threshold.** Comparing a rolling average against a fixed number produces constant false alarms. Drift requires the drop to be **both** statistically distinguishable (p < 0.05) **and** materially large (at least 5 points), with a minimum window size. Improvements are never flagged as drift.

Full reasoning in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## Verification

Everything below runs from a clean clone:

| Check | Result |
|---|---|
| `npm run lint` | 0 errors, 0 warnings |
| `npm run typecheck` | Clean under `strict` + `noUncheckedIndexedAccess` |
| `npm test` | 64 / 64 passing |
| `npm run build` | Compiles, standalone output |
| `npm run seed -- --fresh` | Reproduces all 10 verdicts deterministically |
| Live HTTP pass | All pages and API routes 200; unauthenticated 307/401; zero runtime errors |

Webhook security is tested against unsigned, wrong-secret, tampered-body, stale-timestamp and replayed requests — all correctly rejected.

---

## Known limits

Stated plainly, because a tool that measures confidence should be honest about its own.

- **Human scores are treated as ground truth.** Where reviewers disagree with *each other*, that variance is folded into the measured gap. ScoreTrust cannot separate "the AI is wrong" from "the reviewers are inconsistent." If your reviewers disagree with each other more than the AI disagrees with them, calibrate the reviewers first.
- **Sampling bias is invisible.** If reviewers disproportionately pick already-flagged calls, the figures describe flagged calls rather than all calls, and nothing in the data reveals it.
- **In-process rate limiting.** Per-instance behind a load balancer. Deliberately behind a narrow interface so a shared store drops in.
- **Single operator account.** Right for a focused tool, wrong for a multi-team deployment. No per-team data scoping.
- **Unweighted kappa.** For 1–5 rating questions, weighted kappa would credit near misses. Mean absolute error and a within-one-point rate are reported instead.

## Roadmap

1. **Push verdicts back into platform automation settings** — close the loop rather than informing a human decision
2. **Root-cause grouping** — cluster the disagreements on a failing question; they usually share a cause
3. **Reviewer-against-reviewer calibration** — separates model error from human inconsistency, currently the largest confound
4. **Postgres and shared rate limiting** — contained swaps; the interfaces already assume it
5. **Sample-guided review queues** — direct human review toward the widest intervals, so effort buys the most certainty

---

## Contact

Built by **Kartikeya Mishra**.

[![LinkedIn](https://img.shields.io/badge/LinkedIn-thekartikeyamishra-0a66c2)](https://www.linkedin.com/in/thekartikeyamishra)
[![Email](https://img.shields.io/badge/Email-kartikeyamishra099%40gmail.com-101a2c)](mailto:kartikeyamishra099@gmail.com)

If you run a QA programme and this framing is wrong, I would genuinely like to hear why — that is more useful to me than a star.

## Licence

[MIT](LICENSE)
