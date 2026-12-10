# Calibration report

Calibration measures whether the judge prompt behaves repeatably and agrees
with the labelled examples. It is not proof the judge is accurate: a judge
can be consistently wrong, and labels can be wrong. Every labelled example in
`data/examples.json` is run several times at temperature 0 (3 by default;
the report below states the actual count for that run). A pass example must get
YES every time; a fail example must never get YES. If any example is unstable
or wrong, the calibration fails. The report also shows precision, recall, and
false acceptance/rejection rates, which split agreement by failure direction.
Pipeline metrics include structural rejections; LLM judge metrics include only
valid replies for examples that passed structural checks and reached the model.
Confusion metrics count repeated runs, not independent examples. Current reports
separate all-runs label agreement from judge repeatability (identical valid
verdicts regardless of label), and count invalid replies separately. Invalid
replies fail closed in the pipeline but are excluded from judge confusion counts.
The historical v2 results below retain their original reporting format.

When a run fails, fix the prompt (`prompts/judge-prompt.md`, bump the
version) or fix the example (`data/examples.json`), never the judge output.
Then re-run and record what changed below. A held-out failure is investigated
the same way, but the prompt is not tuned to pass held-out examples: an
example used to tune the prompt stops being held-out.

## How to run it

```bash
cp .env.example .env   # add your OPENAI_API_KEY
npm install
npm run eval -- --write-calibration
```

The runner writes the full per-example results to `results/latest-run.json`
and, with `--write-calibration`, fills in the results section below.

## What changed

_Record each iteration here: date, prompt version, what was changed and why.
Start empty; fill it in as real runs happen._

- 2026-12-09: first real calibration, prompt v1, 14/14 examples stable 3/3, no changes needed.
- 2026-12-09: prompt v2, removed output-format check from rubric; version now derived from the prompt file; 14/14 stable, no behavior change.
- 2026-12-09: added 3 position-bias examples (slug-04, trunc-05, cap-04), dataset now 17; prompt v2 unchanged; 17/17 stable.

## Results

<!-- CALIBRATION RESULTS:BEGIN -->

## Run: 2026-12-09T21:27:50.331Z

- Model: gpt-4o-mini
- Prompt version: v2 (prompts/judge-prompt.md)
- Runs per example: 3, temperature 0
- Example-level agreement: 17/17 (100.0%)
- Run-level agreement: 51/51 (100.0%)

| id | expected | verdicts | stable |
| --- | --- | --- | --- |
| cap-01 | YES | YES, YES, YES | YES |
| cap-02 | YES | YES, YES, YES | YES |
| trunc-01 | YES | YES, YES, YES | YES |
| trunc-02 | YES | YES, YES, YES | YES |
| slug-01 | YES | YES, YES, YES | YES |
| slug-02 | YES | YES, YES, YES | YES |
| pal-01 | YES | YES, YES, YES | YES |
| words-01 | YES | YES, YES, YES | YES |
| cap-03 | NO | NO, NO, NO | YES |
| trunc-03 | NO | NO, NO, NO | YES |
| slug-03 | NO | NO, NO, NO | YES |
| pal-02 | NO | NO, NO, NO | YES |
| words-02 | NO | NO, NO, NO | YES |
| trunc-04 | NO | NO, NO, NO | YES |
| slug-04 | NO | NO, NO, NO | YES |
| trunc-05 | YES | YES, YES, YES | YES |
| cap-04 | NO | NO, NO, NO | YES |

### Disagreements

None. Every example gave the expected verdict on every run.
<!-- CALIBRATION RESULTS:END -->

## Held-out results

The held-out set (`data/heldout-examples.json`) is run by `npm run eval`
when the file exists, and its results land here with `--write-calibration`.
These examples were written after the prompt was frozen and were not used to
develop or tune the rubric. Their labels are provisional until independently
confirmed; a held-out failure can mean the label is wrong.

<!-- HELD-OUT RESULTS:BEGIN -->
<!-- HELD-OUT RESULTS:END -->
