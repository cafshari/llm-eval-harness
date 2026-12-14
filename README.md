# LLM-as-judge eval harness

A small eval harness for a test-generation agent. It answers one question:
**do the tests an AI agent generated actually assert the behavior they were
supposed to?** A second model (the judge) reads the intended behavior and the
generated test and gives a strict YES or NO verdict on meaning, not exact
wording.

This is a portfolio piece and a learning project, not production code. The
judge design is adapted from an illustrative example written to match a
general approach (strict YES/NO verdict, temperature 0, timeout, one retry);
it is not any employer's code, and it contains no employer data or product
names. The example domain is an invented string-utils library
(`capitalize`, `truncate`, `slugify`, `isPalindrome`, `countWords`).

## Design decisions

**Judge by meaning, not wording.** A test that asserts the right behavior in
different words still passes. Exact-match checking would fail correct tests
for cosmetic differences, which is exactly the failure mode this harness
exists to avoid.

**Binary verdicts.** The judge replies YES or NO on the first line. A 1-5
scale looks more informative but invites hedging and makes pass/fail
thresholds arbitrary. Binary keeps the rubric honest: either every clause of
the intent is covered by the assertions, or it is not.

**Cheap structural checks first.** Before the judge is ever called, the
runner checks the generated test deterministically: it must be non-empty, it
must contain an assertion (`expect(...)` or `assert(...)`), and it must
reference the function under test. A test that never asserts anything is a NO
without spending an API call. This is also a guard against verbosity bias: a
long, confident-looking test with no assertion fails here no matter how
polished it reads.

**Temperature 0, three runs per example.** Temperature 0 is nearly
deterministic, not perfectly deterministic, so one run proves nothing. Each
labelled example is judged three times. A pass example must get YES every
time; a fail example must never get YES. If any example flips between runs,
the prompt is not stable enough to trust. Three runs measure repeatability,
not accuracy: a judge can be consistently wrong, so the report also shows
precision, recall, and false acceptance/rejection rates for both the full
pipeline and the LLM judge alone. Structural rejections count as NO for the
pipeline, but are excluded from judge-only metrics because the model never
saw them. A held-out set checks examples the rubric was not tuned on.

**One criterion per rubric check.** The rubric in
`prompts/judge-prompt.md` is three binary checks (coverage, no
contradiction, behavior not style). Compound criteria hide which part
failed; single criteria make a disagreement diagnosable.

**Versioned prompts.** The system prompt lives in `prompts/judge-prompt.md`
(v3) and `src/judge.ts` loads it from there at runtime, so the prompt file
is the single source of truth. When the prompt changes, bump the version,
note it in the file's changelog, and re-run calibration. The iteration is
meant to be visible. The runner reads the version from the file's title
line, so the calibration report always names the prompt that actually ran,
and the loader accepts any version's markers as long as they match the
title.

**Held-out examples.** The calibration set is what the rubric was developed
against, so passing it shows the prompt is stable on familiar ground, not
that the judge is accurate. `data/heldout-examples.json` holds examples
written after the prompt was frozen and not used to tune it; `npm run eval`
runs them automatically when the file exists and reports them separately,
with separate pipeline and judge-only precision, recall, and error rates.
Their labels are
provisional until independently confirmed. If a held-out example fails,
check the label first, and do not tune the prompt to pass it: an example
used to tune the prompt stops being held-out.

**Fix the prompt or the example, never the judge output.** When calibration
fails, the failure is information: either the prompt is ambiguous or the
example is wrong. Editing a verdict to make the numbers look good would
defeat the point of the eval.

**API key only from the environment.** The key comes from `OPENAI_API_KEY`
(loaded from `.env` for local runs, or from CI secrets). It is never
hardcoded and never committed. The base URL and model are also configurable
(`OPENAI_BASE_URL`, `OPENAI_MODEL`), so the same harness can point at any
OpenAI-compatible endpoint.

**Timeout and one retry.** Each judge call has a 20-second timeout
(`JUDGE_TIMEOUT_MS`) and one retry. If both attempts fail, the error
surfaces as a judge infrastructure failure, not as a NO verdict. A verdict
and an infrastructure failure are different things and must never be
confused.

## Failure modes this guards against

- **Verbosity bias.** Longer, more detailed tests can look more correct.
  Mitigation: structural checks first (an assertion is required regardless
  of length), and the rubric judges what is asserted, not how much is
  written.
- **Position bias.** A judge can favor the first or last assertion it reads.
  Mitigation: the rubric states the verdict must be the same if the
  assertions are reordered, and the dataset includes examples where the
  deciding assertion is not first.
- **Sensitivity to small wording changes.** A prompt that flips on a comma
  is not a prompt to trust. Mitigation: the three-run calibration is the
  tripwire. If a wording change flips verdicts, the calibration fails and
  the prompt gets fixed.
- **Wrong labels.** A mislabelled example makes a wrong verdict look
  correct, and agreement rates hide it. Mitigation: precision, recall, and
  error rates split agreement by failure direction, and the held-out set
  checks examples the rubric was not tuned on. Held-out labels are confirmed
  independently before they count.
- **Prompt injection in the candidate test.** A generated test could contain
  text that tries to instruct the judge, for example to always reply YES.
  Mitigation: the system prompt tells the judge to treat the candidate test
  as untrusted data, not instructions.

## Repo layout

- `src/judge.ts` — the judge helper (chat-completions call, timeout, one
  retry, YES/NO parsing) and `assertMeaning` for use as a test gate.
- `src/structural.ts` — cheap deterministic checks run before the judge.
- `src/runner.ts` — the calibration runner: 3 runs per example, agreement
  report, precision/recall and error rates, held-out check, optional
  `--write-calibration`.
- `src/metrics.ts` — confusion-matrix metrics for the end-to-end pipeline
  and the LLM judge alone; structural short-circuits are excluded from the
  judge-only population.
- `src/env.ts` — minimal `.env` loader (no dependency).
- `data/examples.json` — 17 labelled pass/fail examples for the invented
  string-utils domain. Each has an id, the target function, the intended
  behavior (the "what"), the generated test, the expected verdict, and a
  note on why.
- `data/heldout-examples.json` — held-out examples written after the prompt
  was frozen and not used to tune it. Their labels are provisional until
  independently confirmed.
- `prompts/judge-prompt.md` — the versioned judge system prompt and rubric.
- `docs/calibration.md` — the calibration report: the latest run's results,
  plus a log of what changed in each iteration.
- `results/latest-run.json` — written by each run (gitignored).

## How to run it

```bash
cp .env.example .env   # add your OPENAI_API_KEY
npm install
npm run typecheck      # tsc --noEmit
npm run eval           # full calibration run (3 runs per example)
```

Other useful commands:

```bash
npm run eval -- --structural-only     # no API calls, checks the plumbing
npm run eval -- --runs 5              # five runs per example
npm run eval -- --write-calibration   # also fill in docs/calibration.md
npm run eval -- --heldout <path>      # use a different held-out dataset
```

The runner exits 0 when every example agrees with its label on every run and
1 when calibration fails. It exits 2 on judge infrastructure errors, for
example a missing API key.

## Live evaluation on GitHub

Add `OPENAI_API_KEY` under **Settings → Secrets and variables → Actions**
as a repository secret. From **Actions → Live evaluation → Run workflow**,
select `main`. The job skips other branches. Pushes and pull requests run
only the mocked test suite.

The manual run uses `gpt-4o-mini` three times per example (63 judge calls
for the current full dataset, plus possible retries). Held-out evaluation
runs only after calibration passes. Download available JSON reports from
the run's artifacts for seven days, including after a disagreement. Reports
contain raw replies and are visible to readers of this public repository.

## How to calibrate

1. Run `npm run eval`. Read the per-example table and the agreement rates.
2. For each unstable or wrong example, decide: is the prompt ambiguous, or
   is the example wrong? Fix one of them.
3. If you changed the prompt, bump its version in `prompts/judge-prompt.md`
   and note the change.
4. Re-run with `--write-calibration` and record the iteration in
   `docs/calibration.md` under "What changed". The run also checks the
   held-out set and records it separately. Before trusting held-out results,
   confirm the held-out labels independently: they were written after the
   prompt froze, but their expected verdicts still need a second pair of
   eyes.

## Next steps (deliberately left open)

- Grow the dataset: add near-miss wording examples, where the test is
  almost right but misses one clause of the intent.
- Try a second judge model and compare agreement rates; the harness is
  model-agnostic by design.
- Add a fallback provider (the design this was adapted from used one) so a
  single provider outage is an infrastructure note, not a failed run.

## Reading the metrics

Confusion matrices, precision, recall, error rates, and accuracy are **run-level**:
17 examples repeated three times produce 51 outcomes, not 51 independent examples.
“Examples agreeing on every run” is the fraction matching the label on every
repetition; it is not majority-vote unique-example accuracy. **Judge repeatability**
is reported separately: identical valid verdicts on every run, regardless of the
label, excluding structural rejections. A consistently wrong judge is repeatable. One run does not establish
repeatability; console and Markdown reports show n/a for single-run evaluations.
The JSON repeatable flags only describe identical valid verdicts in the observed
runs and should be interpreted alongside `runsPerExample`.

A nonempty reply without a YES/NO first line is **invalid**. It fails closed as NO
in pipeline metrics, is excluded from judge confusion metrics, and never counts
as label agreement or repeatability. Reports show the invalid-response count;
JSON results retain each raw reply in `rawResponses`, aligned with `verdicts`
(`null` means invalid). Structural rejections have no raw replies. Empty replies
and provider failures remain infrastructure errors. Invalid replies fail calibration.
