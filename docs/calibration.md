# Calibration report

Calibration is the proof the judge prompt behaves. Every labelled example in
`data/examples.json` is run 3 times at temperature 0. A pass example must get
YES every time; a fail example must never get YES. If any example is unstable
or wrong, the calibration fails.

When a run fails, fix the prompt (`prompts/judge-prompt.md`, bump the
version) or fix the example (`data/examples.json`), never the judge output.
Then re-run and record what changed below.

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

## Results

<!-- CALIBRATION RESULTS:BEGIN -->

## Run: 2026-12-09T21:14:54.347Z

- Model: gpt-4o-mini
- Prompt version: v2 (prompts/judge-prompt.md)
- Runs per example: 3, temperature 0
- Example-level agreement: 14/14 (100.0%)
- Run-level agreement: 42/42 (100.0%)

| id | expected | verdicts | stable |
| --- | --- | --- | --- |
| cap-01 | YES | YES, YES, YES | yes |
| cap-02 | YES | YES, YES, YES | yes |
| trunc-01 | YES | YES, YES, YES | yes |
| trunc-02 | YES | YES, YES, YES | yes |
| slug-01 | YES | YES, YES, YES | yes |
| slug-02 | YES | YES, YES, YES | yes |
| pal-01 | YES | YES, YES, YES | yes |
| words-01 | YES | YES, YES, YES | yes |
| cap-03 | NO | NO, NO, NO | yes |
| trunc-03 | NO | NO, NO, NO | yes |
| slug-03 | NO | NO, NO, NO | yes |
| pal-02 | NO | NO, NO, NO | yes |
| words-02 | NO | NO, NO, NO | yes |
| trunc-04 | NO | NO, NO, NO | yes |

### Disagreements

None. Every example gave the expected verdict on every run.
<!-- CALIBRATION RESULTS:END -->

## Final agreement rate

_To be filled in after a real run: example-level agreement (examples stable
3/3) and run-level agreement (correct verdicts out of total runs)._
