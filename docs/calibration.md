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

- (no iterations yet)

## Results

<!-- CALIBRATION RESULTS:BEGIN -->

_Results go here. Run `npm run eval -- --write-calibration` after a real run
to fill this section in. It is left as a placeholder on purpose: the numbers
should come from a real run, not from the scaffold._

<!-- CALIBRATION RESULTS:END -->

## Final agreement rate

_To be filled in after a real run: example-level agreement (examples stable
3/3) and run-level agreement (correct verdicts out of total runs)._
