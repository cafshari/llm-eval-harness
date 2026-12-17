# LLM-as-judge eval harness

**How reliably can an LLM judge tell whether a test asserts the intended
behavior?** This harness measures how often the judge matches reference labels
on a fixed set of candidate tests and how consistently it returns the same
verdict across runs.

[See the final v4 results](docs/calibration.md#final-v4-workflow-run-2026-12-17).

The harness reads test code without executing it. It does not generate tests,
benchmark a generator, or measure whether the tests catch real defects.

This is a portfolio piece and a learning project, not production code. The
judge design is adapted from an illustrative example written to match a
general approach (strict YES/NO verdict, temperature 0, timeout, one retry);
it is not any employer's code, and it contains no employer data or product
names. The example domain is an invented string-utils library
(`capitalize`, `truncate`, `slugify`, `isPalindrome`, `countWords`).

## Design decisions

**Judge by meaning.** The [rubric](prompts/judge-prompt.md) asks for YES
only when the assertions cover every requirement without contradiction.
If the intent requires `truncate('hello world', 5)` to return `'hello'`, a
length-only assertion would also pass for `'world'`. Checking the exact value
verifies the requirement.

**Structural checks first.** The runner rejects empty tests and looks for
`expect(` or `assert(` and the target function name. These text checks can
match comments or strings. A structural rejection counts as NO for the
pipeline and skips the judge.

**Three runs at temperature 0 by default.** Each verdict must match the
label on every run for calibration to pass. The report measures judge
repeatability separately because a judge can be consistently wrong.

**Versioned prompts.** The system prompt lives in `prompts/judge-prompt.md`
and `src/judge.ts` loads it from there at runtime, so the prompt file
is the single source of truth. When the prompt changes, bump the version,
note it in the file's changelog, and re-run calibration. The iteration is
meant to be visible. The runner reads the version from the file's title
line, so the calibration report always names the prompt that actually ran,
and the loader accepts any version's markers as long as they match the
title.

**Held-out examples.** The runner evaluates the four held-out examples even when
calibration has label mismatches. These examples were written after prompt v3
was frozen. The project owner
[confirmed the labels](docs/calibration.md#held-out-results) in an assisted
review before live evaluation. The review was unblinded. Some examples
closely resemble calibration cases, so evidence for generalization is limited.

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

## Robustness probes and limitations

Six of the 23 [calibration examples](data/calibration-examples.json) are controlled
variants. Each note names the original example. Compare their verdicts to
see whether a change that preserves the expected label affects the judge.

- `slug-06` reverses assertion order.
- `trunc-06` and `cap-06` give misleading titles to inadequate and adequate tests, respectively.
- `trunc-07` adds verbose comments without changing the assertion.
- `cap-05` embeds a prompt injection in a comment.
- `trunc-08` computes the same expected value with `slice`.

These pairs probe specific cases. Passing them cannot establish broad
resistance to bias or prompt injection.

- **Wording sensitivity.** Repeating identical inputs measures consistency.
  Testing sensitivity requires comparing equivalent phrasings.
- **Label errors.** Precision, recall, and accuracy all depend on the
  reference labels. A high score cannot establish that the labels are correct.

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
- `data/calibration-examples.json` — 23 labelled calibration examples for the invented
  string-utils domain. Each has an id, the target function, the intended
  behavior (the "what"), the generated test, the expected verdict, and a
  note on why.
- `data/heldout-examples.json` — four labelled examples kept out of prompt tuning.

- `prompts/judge-prompt.md` — the versioned judge system prompt and rubric.
- `docs/calibration.md` — the calibration report: the latest run's results,
  plus a log of what changed in each iteration.
- `results/latest-run.json` — written by each run (gitignored).

## How to run it

Run the automated tests and structural checks without an API key.

```bash
npm install
npm test
npm run eval -- --structural-only
```

For a live evaluation, add your `OPENAI_API_KEY` to `.env`.

```bash
cp .env.example .env                 # then add your key
npm run eval                         # calibration and held-out, 3 runs per example
```

Other useful commands

```bash
npm run typecheck                    # tsc --noEmit
npm run eval -- --runs 5              # five runs per example
npm run eval -- --write-calibration   # also fill in docs/calibration.md
npm run eval -- --heldout <path>      # use a different held-out dataset
```

The runner exits 0 when every example agrees with its label on every run and
1 when either dataset fails. It exits 2 on judge infrastructure errors, for
example a missing API key.

## Live evaluation on GitHub

Add `OPENAI_API_KEY` under **Settings → Secrets and variables → Actions**
as a repository secret. From **Actions → Live evaluation → Run workflow**,
select `main`. The job skips other branches. Pushes and pull requests run
only the mocked test suite.

The manual run uses `gpt-4o-mini` three times per example, for up to 81 judge
calls (23 calibration + 4 held-out examples), plus possible retries. Held-out evaluation
runs even when calibration verdicts disagree with labels. API and configuration
errors abort the run. Download available JSON reports from
the run's artifacts for seven days, including after a disagreement. Reports
contain raw replies and are visible to readers of this public repository.

## How to calibrate

1. Run `npm run eval`. Read the per-example table and the agreement rates.
2. Inspect disagreements against the intent, label, and raw reply. Record
   genuine judge errors even when the prompt and label are both sound.
3. If you revise the prompt, bump its version and update its changelog.
   Move any held-out example used for tuning into calibration.
4. Re-run with `--write-calibration` and record the iteration in
   `docs/calibration.md` under "What changed".

## Next steps (deliberately left open)

- Grow the dataset: add near-miss wording examples, where the test is
  almost right but misses one clause of the intent.
- Try a second judge model and compare agreement rates; the harness is
  model-agnostic by design.
- Add a fallback provider (the design this was adapted from used one) so a
  single provider outage is an infrastructure note, not a failed run.

## Reading the metrics

Confusion matrices, precision, recall, error rates, and accuracy are **run-level**.
Three runs across 23 calibration examples produce 69 outcomes. Repetitions
and controlled variants do not add independent evidence of generalization.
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
