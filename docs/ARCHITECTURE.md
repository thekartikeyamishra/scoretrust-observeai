# Architecture

## Shape

```
Observe.AI ──webhook──▶ /api/webhooks/observe ─┐
                                                ├─▶ ingest ─▶ SQLite
Observe.AI ──REST─────▶ /api/sync ─────────────┘                │
                                                                 ▼
                                              analysis ◀── repository
                                                 │
                     ┌───────────────────────────┼───────────────────────┐
                     ▼                           ▼                       ▼
              dashboard (SSR)            /api/metrics (JSON)      /api/export (CSV)
```

Four layers, each depending only on the one beneath it:

| Layer | Location | Knows about |
|---|---|---|
| Presentation | `app/`, `components/` | Analysis output |
| Analysis | `lib/analysis.ts`, `lib/stats/` | Plain numbers |
| Storage | `lib/store/` | SQL |
| Vendor boundary | `lib/observe/` | Observe.AI payload shapes |

The statistics layer has **no dependencies at all** — not on the database, the framework, or the vendor. It is pure functions over arrays of numbers, which is why it can carry 64 tests checked against textbook values.

---

## Decisions worth defending

### The vendor boundary is two files

`lib/observe/types.ts` and `lib/observe/client.ts` are the only places that know what Observe.AI's payloads look like. `normaliseEvaluation` converts a vendor payload into a `NormalisedEvaluation`; nothing downstream ever sees the original.

This matters more than usual here. Observe.AI's API documentation is not public, so those shapes are a reasonable guess rather than a tested contract. Isolating them means a tenant-specific correction is a small edit to one function — and it means the other ~95% of the codebase, including everything that is tested, is unaffected by whether the guess was right.

### Node's built-in SQLite, no ORM

`node:sqlite` ships with Node 22.5+. That means no native compilation, no postinstall binary download, no database server. On Windows in particular, `node-gyp` and Prisma engine downloads are the two things most likely to make `npm install` fail on a reviewer's machine — and a tool nobody can start is worth nothing.

The trade: `node:sqlite` is flagged experimental and prints a warning. The API surface used here is small and stable, all SQL lives in `repository.ts`, and moving to Postgres means swapping the driver in `db.ts` — the queries are ordinary parameterised SQL.

### Verdicts use interval lower bounds

The single most consequential decision in the codebase, in `lib/stats/recommend.ts`.

A question at 96% agreement on 25 reviewed calls has a Wilson lower bound near 80%. Point estimates on small samples are how automation gets switched on for questions that were never ready. Every threshold comparison uses `interval.low`.

The visual design follows from this: `ConfidenceBand` draws the interval as a band, so thin evidence looks thin without anyone reading a number.

### Wilson intervals rather than the normal approximation

QA agreement lives near 100%, where the normal approximation produces bounds above 1 and badly understates uncertainty. At 10 of 10, it gives `[1.0, 1.0]` — infinite confidence from ten observations. Wilson gives `[0.72, 1.0]`, which is the truth.

### Kappa alongside raw agreement

On a question 97% of calls pass, a scorer that always answers "pass" scores 97% and carries no information. Kappa strips out chance agreement. It is reported as `null`, not zero, when every observation falls in one category — there it is genuinely undefined, and printing `0.00` would assert something the data cannot support.

### Drift as a hypothesis test, not a threshold

Comparing a rolling average against a fixed number produces constant false alarms on small windows. `detectDrift` runs a pooled two-proportion z-test between a recent window and the baseline, and requires the drop to be **both** statistically distinguishable (p < 0.05) and materially large (≥ 5 points). Windows under 20 observations return "no signal" rather than a verdict.

Improvements are never flagged as drift.

### Charts hand-written in SVG

`ControlChart` is about eighty lines and ships no client JavaScript. A charting library would have added ~40 kB to draw point estimates — and getting the confidence band *behind* the line, which is the whole reason the chart exists, is easier by hand than by fighting a library's defaults.

Windows with no human reviews are drawn as gaps, not zeroes. Plotting them at the axis floor would invent a collapse that never happened.

### Idempotency everywhere

Webhook senders retry. Backfill windows overlap data already held. So `insertEvaluation` is a no-op when the evaluation ID exists, and `claimDelivery` records delivery IDs to reject replays. Seeding, syncing and re-delivery are all safe to repeat.

### Session and password code are separate files

Middleware runs on the edge runtime, where `node:crypto` does not exist. `lib/session.ts` uses only `jose` (Web Crypto) and works everywhere; `lib/auth.ts` holds scrypt and is server-only. Merging them would break the build in a way whose error message points nowhere useful.

---

## Failure behaviour

| Situation | Response |
|---|---|
| Production start without secrets | Refuses to start, naming each missing value |
| `QUARANTINE_FLOOR > AUTO_SUBMIT_FLOOR` | Refuses to start — no question could reach the review band |
| Malformed webhook body | `202`, logged, not retried |
| Unknown question ID in a payload | Answer dropped; the rest of the evaluation is kept |
| Evaluation with nothing scorable | Rejected and counted, not stored |
| Observe.AI returns 429 or 5xx | Retried three times with backoff, honouring `Retry-After` |
| Sync fails halfway | Partial results kept; `sync_log` records the failure and the count |
| No human reviews for a question | "Not enough data" verdict with the shortfall, not a blank cell |

The pattern: a missing answer is a fact to report, never an error to hide or a zero to invent.

---

## Known limits

**In-process rate limiting.** Per-instance behind a load balancer. Deliberately behind a narrow interface in `lib/ratelimit.ts` so a shared store drops in.

**Single operator account.** Right for a focused tool, wrong for a multi-team deployment. There is no per-team data scoping.

**Human scores are treated as ground truth.** Where reviewers disagree with each other, that variance is folded into the measured gap. ScoreTrust cannot separate "the AI is wrong" from "the reviewers are inconsistent" — a real limitation, and the reason the docs recommend calibrating reviewers first.

**Sampling bias is invisible.** If reviewers disproportionately pick already-flagged calls, the figures describe flagged calls rather than all calls, and nothing in the data reveals it.

**Kappa is unweighted.** For 1–5 rating questions, weighted kappa would credit near misses. Mean absolute error and a within-one rate are reported instead, which covers most of the need.

---

## If this went further

In rough order of value:

1. **Question-level auto-submit control.** Verdicts currently inform a human decision. Pushing cleared/quarantined status back into the platform's automation settings would close the loop.
2. **Root-cause grouping.** Cluster the disagreements on a failing question — they usually share a cause, such as a phrase the model reads as empathy that reviewers do not.
3. **Reviewer calibration.** The same statistics applied reviewer-against-reviewer would separate model error from human inconsistency, which is currently the largest confound.
4. **Postgres and shared rate limiting.** Both are contained swaps; the interfaces already assume it.
5. **Sample-guided review queues.** Direct human reviews toward the questions where the interval is widest, so review effort buys the most certainty.
