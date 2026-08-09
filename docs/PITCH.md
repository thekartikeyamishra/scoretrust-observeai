# Outreach notes

Everything here is a draft to adapt, not a script to paste. The details that make outreach work — the number you actually measured, the thing you actually noticed — have to be yours.

---

## Strategy, briefly

**Lead with the problem, not the ask.** A post that says "I built a thing, please hire me" gets read as a request. A post that says "here is a measurement problem in automated QA, and here is what happens when you measure it properly" gets read as expertise. The second one gets replies from engineers, and engineers are who forward things internally.

**Do not publicly tag executives asking for an offer.** It reads as pressure, it is visible to everyone including the people who would otherwise have advocated for you, and it is the single most common way a good project gets ignored. Post publicly about the problem; send the ask privately.

**Be accurate about what you did and did not build.** You built and tested the statistical engine, the ingestion pipeline and the interface against synthetic data. You did *not* verify the API contract against a live tenant, because their docs are not public. Say so before anyone asks. Engineers trust people who volunteer the limits of their work, and one unearned claim discovered in an interview costs more than the whole project earned.

**Sequence:** post → let it sit 2–3 days → message people who engaged → message 2–3 relevant people directly, referencing the post.

---

## LinkedIn post

> Automated QA scores 100% of calls. That was the hard problem five years ago. It isn't the hard problem now.
>
> The hard problem is that a scorecard mixes questions an AI handles almost perfectly with questions it handles badly — and both arrive in the same report, rendered with the same confidence.
>
> "Was the recording disclosure read?" is objective, verifiable, and cheap to check.
> "Was the empathy appropriate to the situation?" is none of those things.
>
> So I built a small tool that measures the difference. It takes calls scored by both an AI and a human, and reports per question how often they actually agree — with a confidence interval, chance-corrected agreement, and a drift test.
>
> Three things fell out of it that I didn't expect:
>
> 1. On a question 97% of calls pass, a scorer that always says "pass" looks 97% accurate and carries zero information. Raw agreement hides this completely. Cohen's kappa doesn't.
>
> 2. 96% agreement on 25 reviewed calls has a lower bound near 80%. Most QA dashboards show the 96%. That gap is where automation gets switched on for questions that were never ready.
>
> 3. On my test data, one question sat at 91.6% lifetime agreement — comfortable — while the last two weeks had fallen to 81.4%. A lifetime average would have hidden that for months.
>
> The output is one instruction per question: cleared for auto-submit, needs a human, or pull it from automation entirely. Decisions use the lower bound of the interval, never the headline number.
>
> Built on synthetic data, open source, runs locally in about two minutes. Link in the comments.
>
> Curious whether people running QA programmes recognise this — do you track agreement per question, or per scorecard?

**Notes.** Link in the first comment rather than the post body. The closing question is what makes people reply; keep a genuine one. Post Tuesday–Thursday morning in your target timezone.

---

## Comment on someone else's post

Only where it is actually relevant, and only where you add something:

> The measurement problem underneath this is the one I keep running into — agreement gets reported per scorecard, but it varies enormously per question. Objective compliance checks land near 98% against human reviewers; subjective ones can sit in the low 70s. Averaging them produces a number that describes neither. I ended up building something to split it out per question, with confidence intervals, because point estimates on small review samples are badly misleading.

No link unless someone asks. A comment that sells gets ignored; a comment that thinks gets a reply.

---

## Direct message

Keep it under 120 words. No attachment, no CV, one link.

> Hi [name] — I've been working on a measurement problem in automated QA and thought it might be relevant to what your team is doing.
>
> The short version: agreement between AI and human scores varies enormously between questions on the same scorecard, and reporting it as a single figure hides which questions are actually safe to automate. I built a tool that measures it per question with confidence intervals and a drift test, and issues a per-question verdict on auto-submit readiness.
>
> It's open source and runs locally in two minutes: [link]
>
> Built against synthetic data — I don't have API access, so the vendor payload mapping is isolated in one file and untested against a live tenant. Everything else has unit tests.
>
> Would value your read on whether the framing is right, even if the answer is that you already solve this.

**Why this works.** It asks for an opinion, not a job. That is a much easier thing to say yes to, and a reply opens a conversation where the job can come up naturally. The volunteered caveat does real work — it signals you know the difference between a demo and a shipped integration.

---

## If you get a reply

Expect one of four:

**"We already do this."** Excellent outcome. Ask how they handle the confounders — reviewer inconsistency, sampling bias in which calls get double-scored. You will learn something, and an informed follow-up question is more impressive than the project.

**"Interesting, but X is wrong."** Best outcome. Fix it, reply with the commit. Nothing demonstrates how you work more efficiently than that.

**"Are you looking for a role?"** Say yes, plainly. Name what you want to work on.

**Silence.** Normal. Do not follow up more than once, and leave two weeks. Send the next thing you build instead.

---

## Interview preparation

The project only helps if you can defend it. Be ready for:

**"Why Wilson intervals and not the normal approximation?"** QA agreement lives near 100%, where the normal approximation gives bounds above 1 and understates uncertainty. At 10 of 10 it claims `[1.0, 1.0]` — infinite confidence from ten observations.

**"Why kappa as well as raw agreement?"** Class imbalance. On a question 97% of calls pass, always answering "pass" scores 97% with zero information.

**"How do you know the human is right?"** You don't — and this is the sharpest question in the set. The tool treats human scores as ground truth, so reviewer inconsistency is folded into the measured gap. If reviewers disagree with each other more than the AI disagrees with them, calibrate the reviewers first. It's documented as a limitation. Say so directly; do not defend it.

**"What breaks at scale?"** In-process rate limiting becomes per-instance behind a load balancer. SQLite is a single writer. Both are behind narrow interfaces for that reason.

**"Did you test against the real API?"** No. Documentation isn't public. The vendor mapping is two files and clearly marked; everything downstream is independent and tested. Never soften this one.

**"What would you build next?"** Reviewer-against-reviewer calibration, because it separates model error from human inconsistency, which is currently the largest confound in the output.

---

## Adapting this for other companies

The engine is not specific to any vendor. What changes is the boundary in `lib/observe/` and the framing.

For a company working on Indian-language speech and models, the sharpest version of this project is different and probably stronger: **agreement measured per language and per accent**. A QA model that agrees with reviewers 95% of the time on English calls and 78% on Hindi–English code-switched ones is a real and measurable finding, and it is exactly the kind of evaluation gap that matters to teams building multilingual models. The statistics layer needs no changes — group by language instead of by question and the entire analysis carries over.

That is a genuinely different project with a different story, and it would need its own honest data. Worth doing separately rather than re-pitching this one with the labels changed.
