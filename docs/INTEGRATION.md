# Connecting a real tenant

ScoreTrust needs one thing: evaluations of the same conversation from both the AI and a human reviewer. Everything else follows from that.

---

## 1. Register your scorecard

ScoreTrust never invents questions — answers referencing an unknown question ID are dropped rather than guessed at. So the scorecard is registered first.

The seed script shows the shape (`scripts/seed.ts`). For a real tenant, call `registerScorecard` with your questions:

```ts
import { registerScorecard } from "@/lib/ingest";

registerScorecard("sc_your_scorecard", "Collections QA v4", [
  {
    id: "q_recording_notice",     // must match the questionId in evaluations
    code: "Q03",                  // what your team calls it
    text: "Stated the call recording notice",
    kind: "binary",               // "binary" | "scale"
    scaleMax: 1,                  // 5 for a 1–5 rating question
    category: "Compliance",
  },
  // …
]);
```

`kind` matters. Binary questions are scored on exact agreement. Scale questions additionally report mean absolute error and a within-one-point rate, because a reviewer scoring 4 where the AI scored 5 is a different situation from 4 against 1.

---

## 2. Point a webhook at ScoreTrust

**Endpoint:** `POST /api/webhooks/observe`

This route is deliberately outside the session check — it authenticates with a signature, because the caller is a server rather than a person.

### Expected headers

| Header | Notes |
|---|---|
| `x-observe-signature` | HMAC-SHA256 hex digest. `sha256=` prefix accepted. |
| `x-observe-timestamp` | Epoch seconds or milliseconds. Must be within 5 minutes. |

`x-signature` and `x-timestamp` are accepted as fallbacks.

### Signature scheme

```
signature = HMAC_SHA256(secret, timestamp + "." + rawRequestBody)
```

Computed over the **raw bytes**. The route reads the body as text before parsing it as JSON, because parsing and re-serialising would reorder keys and break the digest.

Verifying your sender:

```bash
SECRET="your-webhook-secret"
TS=$(node -e "console.log(Date.now())")
BODY='{"deliveryId":"dlv_1","event":"evaluation.completed","data":{...}}'
SIG=$(node -e "
  const c = require('node:crypto');
  process.stdout.write(
    c.createHmac('sha256', process.argv[1])
     .update(process.argv[2] + '.' + process.argv[3])
     .digest('hex'));
" "$SECRET" "$TS" "$BODY")

curl -X POST http://localhost:3000/api/webhooks/observe \
  -H "Content-Type: application/json" \
  -H "x-observe-timestamp: $TS" \
  -H "x-observe-signature: $SIG" \
  -d "$BODY"
```

### Payload

```json
{
  "deliveryId": "dlv_01H…",
  "event": "evaluation.completed",
  "data": {
    "evaluationId": "ev_98765",
    "conversationId": "conv_12345",
    "scorecardId": "sc_your_scorecard",
    "source": "human",
    "agentId": "ag_101",
    "agentName": "Priya Raman",
    "team": "Early stage",
    "reviewerId": "rv_01",
    "occurredAt": "2026-08-01T10:15:00.000Z",
    "answers": [
      { "questionId": "q_recording_notice", "value": "yes" },
      { "questionId": "q_overall", "value": 4 }
    ]
  }
}
```

**`source` is the field that matters most.** ScoreTrust exists to compare AI scores against human scores, so a payload that cannot be attributed to one or the other is rejected rather than guessed at.

`conversationId` is the join key. The AI evaluation and the human evaluation of the same call must carry the same value, or they will never be compared.

`value` is permissive: booleans, `"yes"`/`"no"`/`"pass"`/`"fail"`/`"met"`, numbers, and numeric strings all work. `"n/a"` and `"skipped"` are dropped rather than scored zero — coercing them would manufacture disagreement that never happened.

`deliveryId` must be unique per delivery attempt. It is what makes retries safe.

### Handled events

`evaluation.completed`, `evaluation.updated`, `auto_qa.evaluation.completed`, `manual_qa.evaluation.submitted`.

Anything else returns `202` and is ignored. Extend `SUPPORTED_EVENTS` in `src/lib/observe/types.ts`.

### Responses

Chosen with the sender's retry logic in mind: anything a retry could fix returns 5xx, anything it cannot returns 2xx or 4xx so the sender stops.

| Status | Meaning |
|---|---|
| `200 {"accepted":true,"ingested":1}` | Stored |
| `200 {"accepted":true,"duplicate":true}` | Already seen this delivery — safe |
| `202 {"accepted":false}` | Understood but not applicable; do not retry |
| `401` | Signature failed — check the shared secret and clock skew |
| `413` | Body over 2 MB |
| `429` | Rate limited; honour `Retry-After` |
| `503` | No scorecard registered yet — retry after fixing |

---

## 3. Backfill history

Webhooks keep the picture current. This fills in what happened before the integration existed.

```bash
curl -X POST http://localhost:3000/api/sync \
  -H "Content-Type: application/json" \
  -b "scoretrust_session=…" \
  -d '{"days": 90}'
```

Requires `OBSERVE_MODE=live` and `OBSERVE_API_TOKEN`. Ingestion is idempotent, so overlapping windows and re-runs are safe.

> **Read this before going live.** `EVALUATIONS_PATH` and the query parameter names in `src/lib/observe/client.ts` follow the conventional shape of evaluation-listing APIs; they have not been tested against a live Observe.AI tenant, because the API documentation is not public. Confirm them against your tenant's developer docs and adjust that one file. No other module references a vendor URL.

If field *names* differ from the schema above, edit `normaliseEvaluation` in `src/lib/observe/types.ts`. That function is the entire vendor boundary — everything downstream consumes its normalised output.

---

## 4. Read the verdicts

**Dashboard** — `/`, ranked by risk.

**JSON** — `GET /api/metrics`, so verdicts can drive something other than this dashboard:

```json
{
  "summary": { "counts": { "cleared": 4, "review": 3, "quarantine": 2, "insufficient": 1 },
                "exposedMonthly": 2401, "automationReadyShare": 0.441 },
  "questions": [{
    "code": "Q08",
    "verdict": "review",
    "headline": "Agreement is falling",
    "agreement": { "rate": 0.916, "low": 0.890, "high": 0.936, "sampleSize": 582, "kappa": 0.62 },
    "drift": { "detected": true, "baselineRate": 0.942, "recentRate": 0.814, "pValue": 7.48e-6 }
  }]
}
```

Useful downstream: a nightly alert when a question drifts, or a gate that refuses to widen auto-submit while anything is quarantined.

**CSV** — `GET /api/export`. QA calibration sessions run on spreadsheets, and a file a lead can sort and paste into their own deck is worth more than another dashboard to log into.

---

## Tuning the thresholds

Defaults in `.env.local`:

```
MIN_SAMPLE_SIZE=30      # human reviews before any verdict is issued
AUTO_SUBMIT_FLOOR=0.90  # interval lower bound required to clear a question
QUARANTINE_FLOOR=0.75   # lower bound below which a question is pulled
```

These are defaults, not findings. A collections programme under regulatory scrutiny might set the floor at 0.95 for compliance questions; a retail support team might accept 0.85. Startup fails fast if `QUARANTINE_FLOOR` exceeds `AUTO_SUBMIT_FLOOR`, since no question could then land in the review band.

## Operating notes

**Sampling.** Verdict quality depends on humans reviewing a reasonably random slice of calls. If reviewers disproportionately pick calls that were already flagged, agreement figures describe flagged calls, not all calls. ScoreTrust cannot detect that from the data — it is a process question worth confirming before acting on the numbers.

**Which human is right.** ScoreTrust treats human scores as ground truth. Where reviewers themselves disagree, that inter-rater variance is folded into the measured gap. If your reviewers disagree with each other more than the AI disagrees with them, calibrate the reviewers first.

**Scaling.** Ingestion is a single indexed insert per evaluation and comfortably handles enterprise webhook volume on one instance. If you outgrow it: move storage to Postgres by swapping the driver in `src/lib/store/db.ts`, and move the rate limiter to a shared store — it is deliberately behind a narrow interface for that reason.
