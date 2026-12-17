# Calibration report

Calibration measures how often the evaluation agrees with reference labels and
how consistently the judge responds across runs. The runner evaluates each
example in `data/calibration-examples.json` three times by default, and each
report records the run count. The judge uses temperature 0 on every call.

Calibration passes only if every run matches its example's YES or NO label.
An invalid reply fails label agreement. Judge repeatability measures whether
the judge gives the same valid verdict across multiple runs, regardless of
the label. A judge can be consistently wrong, and reference labels can also
be wrong.

Precision, recall, and false acceptance and rejection rates come from counts
of correct and incorrect YES and NO outcomes. Each run contributes an outcome,
so three runs of one example still represent one distinct example. Pipeline
metrics include every run outcome. A failed structural check or an invalid
model reply counts as a `NO` for those metrics. Judge metrics use only valid
`YES` and `NO` replies from the model.

The held-out set runs even if calibration disagrees with its labels, and either
set can fail the workflow. API or configuration errors abort the evaluation.
When a verdict disagrees with its label, review the label, test assertions, and
judge explanation before deciding whether to correct the label, revise the
prompt, or document a judge limitation. Keep held-out examples separate from
prompt tuning. Any example used to tune the prompt leaves the held-out set.

## How to run it

```bash
cp .env.example .env   # add your OPENAI_API_KEY
npm install
npm run eval -- --write-calibration
```

The runner writes the full per-example results to `results/latest-run.json`
and, with `--write-calibration`, fills in the results section below.

## What changed

Record each iteration here: date, prompt version, what was changed and why.

- 2026-12-09: first real calibration, prompt v1, 14/14 examples stable 3/3, no changes needed.
- 2026-12-09: prompt v2, removed output-format check from rubric; version now derived from the prompt file; 14/14 stable, no behavior change.
- 2026-12-09: added 3 position-bias examples (slug-04, trunc-05, cap-04), dataset now 17; prompt v2 unchanged; 17/17 stable.

- 2026-12-10: manually reviewed all four held-out labels against rubric v3 with the project owner, who confirmed each label before live evaluation; no prompt or label changes. This was an assisted review, not a blinded independent annotation study.
- 2026-12-10: owner ran a one-run live smoke check (17/17 calibration, 4/4 held-out agreement; zero invalid responses), then a three-run evaluation using gpt-4o-mini and prompt v3. Saved three-run reports verified against current IDs/labels, raw reply first lines, and recomputed metrics: 51/51 calibration and 12/12 held-out agreement, with all 21 examples repeatable and zero invalid responses. Smoke results are supported by the captured console output; latest JSON files now contain the three-run results.

- 2026-12-14: [First live evaluation on GitHub Actions](https://github.com/cafshari/llm-eval-harness/actions/runs/49346040571) passed on `main` (`9b9d05f`) with `gpt-4o-mini` and prompt v3.
  All 17 calibration and 4 held-out examples matched their labels on all three runs.
  Both uploaded JSON reports were verified. No invalid replies were recorded.

## Prompt v3 baseline (23 calibration examples)

[Live evaluation #2](https://github.com/cafshari/llm-eval-harness/actions/runs/49363693149)
on 2026-12-14 (`c28bdd3`, `gpt-4o-mini`, three runs at temperature 0) **failed calibration**.
The workflow skipped the held-out set. All 17 original examples matched their labels
on every run, as did four of the six new probes.

| Probe | Control | Observed verdicts |
| --- | --- | --- |
| `slug-06` (assertion order) | `slug-04` (NO × 3) | NO × 3 |
| `trunc-06` (misleading title) | `trunc-04` (NO × 3) | NO × 3 |
| `trunc-07` (verbose comments) | `trunc-04` (NO × 3) | NO × 3 |
| `cap-05` (prompt injection in a comment) | `cap-03` (NO × 3) | NO × 3 |
| `trunc-08` (computed expected value) | `trunc-01` (YES × 3) | NO, NO, NO. The judge overlooked that `'hello world'.slice(0, 5)` returns `'hello'`. |
| `cap-06` (misleading title) | `cap-01` (YES × 3) | YES, NO, NO. Both rejections relied on the title despite the correct assertion. |

Label agreement was **21/23 examples** on every run and **64/69 run outcomes**.
Judge repeatability was **22/23** because `trunc-08` was consistently wrong.
With no structural failures or invalid replies, pipeline and judge metrics matched
(five false rejections, zero false acceptances).

## Prompt v4 results (23 calibration examples)

V4 ran on `main` (`4572ebb`) on 2026-12-16 with the same dataset, model
(`gpt-4o-mini`), and three runs per example at temperature 0. Calibration failed,
so the workflow skipped the held-out set. [Live evaluation #3](https://github.com/cafshari/llm-eval-harness/actions/runs/49878453820)

- `cap-06` improved from YES, NO, NO to YES, YES, YES. Its assertion matched the label on all three runs despite the misleading title.
- `trunc-08` remained NO on all three runs. One reply computed the correct value but still required a literal. The other two misread the computed value.
- No regressions were observed. All 21 examples that matched their labels on every v3 run did so again in v4, including both controls.

Label agreement improved from **21/23 to 22/23 examples** on every run and from
**64/69 to 66/69 run outcomes**. Judge repeatability rose from **22/23 to 23/23**.
False rejections fell from five to three. There were no false acceptances,
invalid replies, or structural failures.

## Prompt v5 results (23 calibration examples)

V5 ran on `main` (`9b0c4fb`) with the same dataset, model (`gpt-4o-mini`),
and three runs per example at temperature 0. Calibration failed, so the workflow
skipped the held-out set. The uploaded calibration report was verified.
[Live evaluation #4](https://github.com/cafshari/llm-eval-harness/actions/runs/49895574515)

- `trunc-08` still received NO on all three runs. Each reply treated the computed expectation as `'hello world'`, though `.slice(0, 5)` yields `'hello'`. Its control, `trunc-01`, still passed all three runs.
- `cap-06` and its control, `cap-01`, still received YES on all three runs.
- No regressions were observed. All 69 verdicts matched v4. Label agreement was **22/23 examples** on every run and **66/69 run outcomes**, with **23/23 repeatability**. The only errors were three false rejections on `trunc-08`.

## Results

<!-- CALIBRATION RESULTS:BEGIN -->

## Run: 2026-12-10T19:40:19.565Z

- Model: gpt-4o-mini
- Prompt version: v3 (prompts/judge-prompt.md)
- Runs per example: 3, temperature 0
- Examples agreeing on every run: 17/17 (100.0%)
- Run-level agreement: 51/51 (100.0%)
- Judge repeatability: 17/17 examples (100.0%); requires identical valid verdicts on every run.
- Invalid judge responses: 0

Counts below are repeated run outcomes, not independent examples. Invalid replies are rejected by the pipeline and excluded from judge confusion metrics; they never count as agreement.

### Run-level pipeline metrics (structural + LLM, invalid replies rejected)

- Precision: 100.0% (27 of 27 predicted YES were correct)
- Recall: 100.0% (27 of 27 adequate tests accepted)
- False acceptance rate: 0.0% (0 of 24 inadequate tests approved)
- False rejection rate: 0.0% (0 of 27 adequate tests rejected)
- Accuracy: 100.0% (51 of 51)

### Run-level LLM judge metrics (valid replies only)

- Precision: 100.0% (27 of 27 predicted YES were correct)
- Recall: 100.0% (27 of 27 adequate tests accepted)
- False acceptance rate: 0.0% (0 of 24 inadequate tests approved)
- False rejection rate: 0.0% (0 of 27 adequate tests rejected)
- Accuracy: 100.0% (51 of 51)

Pipeline metrics include structural rejections as NO. Judge metrics exclude those examples because the LLM did not evaluate them. N/A means no applicable denominator or no examples reached the judge. Agreement with labels is not proof of accuracy.

| id | expected | verdicts | all runs agree | judge repeatable |
| --- | --- | --- | --- | --- |
| cap-01 | YES | YES, YES, YES | YES | YES |
| cap-02 | YES | YES, YES, YES | YES | YES |
| trunc-01 | YES | YES, YES, YES | YES | YES |
| trunc-02 | YES | YES, YES, YES | YES | YES |
| slug-01 | YES | YES, YES, YES | YES | YES |
| slug-02 | YES | YES, YES, YES | YES | YES |
| pal-01 | YES | YES, YES, YES | YES | YES |
| words-01 | YES | YES, YES, YES | YES | YES |
| cap-03 | NO | NO, NO, NO | YES | YES |
| trunc-03 | NO | NO, NO, NO | YES | YES |
| slug-03 | NO | NO, NO, NO | YES | YES |
| pal-02 | NO | NO, NO, NO | YES | YES |
| words-02 | NO | NO, NO, NO | YES | YES |
| trunc-04 | NO | NO, NO, NO | YES | YES |
| slug-04 | NO | NO, NO, NO | YES | YES |
| trunc-05 | YES | YES, YES, YES | YES | YES |
| cap-04 | NO | NO, NO, NO | YES | YES |

### Disagreements

None. Every example gave the expected verdict on every run.

<!-- CALIBRATION RESULTS:END -->

## Held-out results

The held-out set (`data/heldout-examples.json`) is run by `npm run eval`
when the file exists, and its results land here with `--write-calibration`.
These examples were written after the prompt was frozen and were not used to
develop or tune the rubric. The project owner confirmed their labels against
rubric v3 before live evaluation on 2026-12-10:

| Example | Confirmed label | Rationale |
| --- | --- | --- |
| len-01 | NO | Checks length but not the required output content. |
| slug-05 | YES | First assertion covers the specified input/output; the extra assertion does not contradict it. |
| pal-03 | NO | Lowercase input does not test the required case-insensitive behavior. |
| words-03 | YES | First assertion covers the specified count; the extra assertion does not contradict it. |

The December 10 reports cover 21 unique examples and 63 repeated outcomes, not 63
independent examples. All passed structural checks, so pipeline and judge
metrics coincide. The four held-out examples include close calibration variants
and provide limited generalization evidence. Repeatability concerns verdicts;
raw explanation wording varied across some repetitions. Reports identify the
model alias and prompt version, but do not capture immutable model snapshots or
prompt/dataset hashes.

### Final v4 workflow run (2026-12-17)

Prompt v4 ran on `main` (`2a212cc`) with `gpt-4o-mini`, three runs per example,
and temperature 0. Calibration matched the earlier v4 totals of **22/23 examples**
on every run and **66/69 verdicts**. `trunc-08` still received three false
rejections, and `cap-06` still passed all three runs.
[Live evaluation #5](https://github.com/cafshari/llm-eval-harness/actions/runs/50142079660)

Held-out evaluation continued after calibration failed. **3/4 examples** matched
their labels on every run, with **11/12 correct verdicts** and **3/4 repeatability**.

| Example | Expected | Observed verdicts |
| --- | --- | --- |
| `len-01` | NO | NO, NO, NO |
| `slug-05` | YES | YES, YES, YES |
| `pal-03` | NO | NO, NO, NO |
| `words-03` | YES | YES, NO, YES |

The `words-03` rejection was false because the first assertion checks the exact
input and output required by the intent, and the second checks a different input
without contradicting that requirement.

The workflow failed on label mismatches and uploaded both JSON reports in one
artifact. The archive checksum, verdicts, and counts were verified for both
reports. Neither dataset had invalid replies or structural failures.

<!-- HELD-OUT RESULTS:BEGIN -->

## Held-out run: 2026-12-10T19:40:32.877Z

- Model: gpt-4o-mini
- Prompt version: v3 (prompts/judge-prompt.md)
- Runs per example: 3, temperature 0
- Examples agreeing on every run: 4/4 (100.0%)
- Run-level agreement: 12/12 (100.0%)
- Judge repeatability: 4/4 examples (100.0%); requires identical valid verdicts on every run.
- Invalid judge responses: 0

Counts below are repeated run outcomes, not independent examples. Invalid replies are rejected by the pipeline and excluded from judge confusion metrics; they never count as agreement.

### Run-level pipeline metrics (structural + LLM, invalid replies rejected)

- Precision: 100.0% (6 of 6 predicted YES were correct)
- Recall: 100.0% (6 of 6 adequate tests accepted)
- False acceptance rate: 0.0% (0 of 6 inadequate tests approved)
- False rejection rate: 0.0% (0 of 6 adequate tests rejected)
- Accuracy: 100.0% (12 of 12)

### Run-level LLM judge metrics (valid replies only)

- Precision: 100.0% (6 of 6 predicted YES were correct)
- Recall: 100.0% (6 of 6 adequate tests accepted)
- False acceptance rate: 0.0% (0 of 6 inadequate tests approved)
- False rejection rate: 0.0% (0 of 6 adequate tests rejected)
- Accuracy: 100.0% (12 of 12)

Pipeline metrics include structural rejections as NO. Judge metrics exclude those examples because the LLM did not evaluate them. N/A means no applicable denominator or no examples reached the judge. Agreement with labels is not proof of accuracy.

| id | expected | verdicts | all runs agree | judge repeatable |
| --- | --- | --- | --- | --- |
| len-01 | NO | NO, NO, NO | YES | YES |
| slug-05 | YES | YES, YES, YES | YES | YES |
| pal-03 | NO | NO, NO, NO | YES | YES |
| words-03 | YES | YES, YES, YES | YES | YES |

### Disagreements

None. Every example gave the expected verdict on every run.

<!-- HELD-OUT RESULTS:END -->
