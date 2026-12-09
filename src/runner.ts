// src/runner.ts
// Calibration runner.
//
// Loads the labelled dataset (data/examples.json), runs the judge 3 times per
// example at temperature 0, and reports agreement.
//
// A pass example must get YES every time; a fail example must never get YES.
// Temperature 0 is nearly deterministic, not perfectly deterministic, so the
// three runs are the actual proof the prompt behaves. If any example is
// unstable or wrong, the calibration fails and the fix goes into the prompt
// or the example, never into the judge output.
//
// Usage:
//   npm run eval                          full run (needs OPENAI_API_KEY)
//   npm run eval -- --structural-only    no API calls, structural checks only
//   npm run eval -- --write-calibration  also fill in docs/calibration.md
//   npm run eval -- --runs 5             five runs per example instead of three

import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadDotEnv } from './env';
import {
  JudgeError,
  judgeMeaning,
  loadJudgeConfig,
  loadPromptVersion,
  loadSystemPrompt,
  type Verdict,
} from './judge';
import { checkGeneratedTest } from './structural';

interface Example {
  id: string;
  target: string;
  intent: string;
  generatedTest: string;
  expectedVerdict: Verdict;
  note: string;
}

interface ExampleResult {
  id: string;
  expected: Verdict;
  verdicts: Verdict[];
  structuralFailed: boolean;
  failedChecks: string[];
  stable: boolean;
  note: string;
}

interface RunReport {
  ranAt: string;
  model: string;
  promptVersion: string;
  runsPerExample: number;
  exampleCount: number;
  stableCount: number;
  exampleAgreement: number;
  totalRuns: number;
  correctRuns: number;
  runAgreement: number;
  results: ExampleResult[];
}

const RUNS_DEFAULT = 3;
const CALIBRATION_BEGIN = '<!-- CALIBRATION RESULTS:BEGIN -->';
const CALIBRATION_END = '<!-- CALIBRATION RESULTS:END -->';

function parseArgs(argv: string[]): {
  dataPath: string;
  runs: number;
  structuralOnly: boolean;
  writeCalibration: boolean;
} {
  let dataPath = path.resolve(__dirname, '..', 'data', 'examples.json');
  let runs = RUNS_DEFAULT;
  let structuralOnly = false;
  let writeCalibration = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data' && argv[i + 1]) {
      dataPath = path.resolve(argv[++i]);
    } else if (arg === '--runs' && argv[i + 1]) {
      runs = Number(argv[++i]);
      if (!Number.isInteger(runs) || runs < 1) {
        throw new Error('--runs must be a positive integer.');
      }
    } else if (arg === '--structural-only') {
      structuralOnly = true;
    } else if (arg === '--write-calibration') {
      writeCalibration = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { dataPath, runs, structuralOnly, writeCalibration };
}

function loadExamples(dataPath: string): Example[] {
  const raw = fs.readFileSync(dataPath, 'utf8');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`Expected a JSON array in ${dataPath}.`);
  }
  for (const [i, ex] of parsed.entries()) {
    const e = ex as Partial<Example>;
    if (
      typeof e.id !== 'string' ||
      typeof e.target !== 'string' ||
      typeof e.intent !== 'string' ||
      typeof e.generatedTest !== 'string' ||
      (e.expectedVerdict !== 'YES' && e.expectedVerdict !== 'NO') ||
      typeof e.note !== 'string'
    ) {
      throw new Error(
        `Example at index ${i} in ${dataPath} is missing a required field ` +
          '(id, target, intent, generatedTest, expectedVerdict YES/NO, note).',
      );
    }
  }
  return parsed as Example[];
}

function buildCalibrationMarkdown(report: RunReport): string {
  const lines: string[] = [];
  lines.push(`## Run: ${report.ranAt}`);
  lines.push('');
  lines.push(`- Model: ${report.model}`);
  lines.push(`- Prompt version: ${report.promptVersion}`);
  lines.push(`- Runs per example: ${report.runsPerExample}, temperature 0`);
  lines.push(
    `- Example-level agreement: ${report.stableCount}/${report.exampleCount} ` +
      `(${(report.exampleAgreement * 100).toFixed(1)}%)`,
  );
  lines.push(
    `- Run-level agreement: ${report.correctRuns}/${report.totalRuns} ` +
      `(${(report.runAgreement * 100).toFixed(1)}%)`,
  );
  lines.push('');
  lines.push('| id | expected | verdicts | stable |');
  lines.push('| --- | --- | --- | --- |');
  for (const r of report.results) {
    lines.push(
      `| ${r.id} | ${r.expected} | ${r.verdicts.join(', ')} | ` +
        `${r.stable ? 'yes' : 'NO'} |`,
    );
  }
  lines.push('');
  const unstable = report.results.filter((r) => !r.stable);
  lines.push('### Disagreements');
  lines.push('');
  if (unstable.length === 0) {
    lines.push('None. Every example gave the expected verdict on every run.');
  } else {
    for (const r of unstable) {
      lines.push(
        `- ${r.id}: expected ${r.expected} every time, got ${r.verdicts.join(', ')}. ` +
          `${r.note}` +
          (r.structuralFailed
            ? ` Structural check failed: ${r.failedChecks.join('; ')}.`
            : ''),
      );
    }
  }
  lines.push('');
  return lines.join('\n');
}

function writeCalibration(report: RunReport): void {
  const calPath = path.resolve(__dirname, '..', 'docs', 'calibration.md');
  const text = fs.readFileSync(calPath, 'utf8');
  const begin = text.indexOf(CALIBRATION_BEGIN);
  const end = text.indexOf(CALIBRATION_END);
  if (begin === -1 || end === -1 || end <= begin) {
    console.log(
      'Note: calibration markers not found in docs/calibration.md, skipping --write-calibration.',
    );
    return;
  }
  const updated =
    text.slice(0, begin + CALIBRATION_BEGIN.length) +
    '\n\n' +
    buildCalibrationMarkdown(report) +
    text.slice(end);
  fs.writeFileSync(calPath, updated);
  console.log(`Calibration results written to ${calPath}`);
}

function runStructuralOnly(examples: Example[]): void {
  // Plumbing check only: dataset loads, structural checks run, no judge
  // calls are made. This mode does not produce a calibration verdict,
  // because no judge ever sees the examples.
  let passed = 0;
  for (const example of examples) {
    const structural = checkGeneratedTest(example.generatedTest, example.target);
    if (structural.passed) {
      passed++;
      console.log(`${example.id} | structural checks passed`);
    } else {
      console.log(
        `${example.id} | STRUCTURAL FAIL: ${structural.failedChecks.join('; ')}`,
      );
    }
  }
  console.log('');
  console.log(`Structural checks: ${passed}/${examples.length} passed.`);
  if (passed === examples.length) {
    console.log(
      'Plumbing OK: dataset loads, structural checks run, no judge calls made.',
    );
  } else {
    console.log('Fix the failing examples, then re-run.');
    process.exit(1);
  }
}

async function main(): Promise<void> {
  loadDotEnv();
  const { dataPath, runs, structuralOnly, writeCalibration: shouldWriteCalibration } =
    parseArgs(process.argv.slice(2));
  const examples = loadExamples(dataPath);

  console.log(`Loaded ${examples.length} labelled examples from ${dataPath}.`);
  if (structuralOnly) {
    console.log('Structural-only mode: no judge API calls will be made.');
    runStructuralOnly(examples);
    return;
  }
  console.log(`Runs per example: ${runs}, temperature 0.`);

  const config = loadJudgeConfig();
  const systemPrompt = loadSystemPrompt();

  const results: ExampleResult[] = [];
  for (const example of examples) {
    const structural = checkGeneratedTest(example.generatedTest, example.target);
    const verdicts: Verdict[] = [];
    if (!structural.passed) {
      // A structural failure is a NO without calling the judge.
      for (let i = 0; i < runs; i++) verdicts.push('NO');
    } else {
      for (let i = 0; i < runs; i++) {
        const { verdict } = await judgeMeaning(
          example.intent,
          example.generatedTest,
          config,
          systemPrompt,
        );
        verdicts.push(verdict);
      }
    }

    const stable = verdicts.every((v) => v === example.expectedVerdict);
    results.push({
      id: example.id,
      expected: example.expectedVerdict,
      verdicts,
      structuralFailed: !structural.passed,
      failedChecks: structural.failedChecks,
      stable,
      note: example.note,
    });

    const tag = structural.passed ? '' : ' (structural fail)';
    console.log(
      `${example.id} | expected ${example.expectedVerdict} | ` +
        `${verdicts.join(', ')} | ${stable ? 'stable' : 'UNSTABLE'}${tag}`,
    );
  }

  const stableCount = results.filter((r) => r.stable).length;
  const totalRuns = results.length * runs;
  const correctRuns = results.reduce(
    (sum, r) => sum + r.verdicts.filter((v) => v === r.expected).length,
    0,
  );

  const report: RunReport = {
    ranAt: new Date().toISOString(),
    model: config.model,
    promptVersion: `${loadPromptVersion()} (prompts/judge-prompt.md)`,
    runsPerExample: runs,
    exampleCount: results.length,
    stableCount,
    exampleAgreement: results.length ? stableCount / results.length : 0,
    totalRuns,
    correctRuns,
    runAgreement: totalRuns ? correctRuns / totalRuns : 0,
    results,
  };

  console.log('');
  console.log(
    `Example-level agreement: ${stableCount}/${results.length} ` +
      `(${(report.exampleAgreement * 100).toFixed(1)}%)`,
  );
  console.log(
    `Run-level agreement: ${correctRuns}/${totalRuns} ` +
      `(${(report.runAgreement * 100).toFixed(1)}%)`,
  );

  const resultsDir = path.resolve(__dirname, '..', 'results');
  fs.mkdirSync(resultsDir, { recursive: true });
  const resultsPath = path.join(resultsDir, 'latest-run.json');
  fs.writeFileSync(resultsPath, JSON.stringify(report, null, 2));
  console.log(`Full results written to ${resultsPath}`);

  if (shouldWriteCalibration) {
    writeCalibration(report);
  }

  const unstable = results.filter((r) => !r.stable);
  if (unstable.length > 0) {
    console.log('');
    console.log(
      `Calibration failed: ${unstable.length} example(s) gave an unstable or wrong verdict:`,
    );
    for (const r of unstable) {
      console.log(
        `- ${r.id}: expected ${r.expected} every time, got ${r.verdicts.join(', ')}.`,
      );
    }
    console.log(
      'Fix the prompt or the example, not the judge output, then re-run.',
    );
    process.exit(1);
  }

  console.log('');
  console.log(
    'Calibration passed: every labelled example gave the expected verdict ' +
      `${runs} out of ${runs} times.`,
  );
}

main().catch((err: unknown) => {
  if (err instanceof JudgeError) {
    console.error(`Judge error: ${err.message}`);
  } else {
    console.error(err instanceof Error ? err.message : String(err));
  }
  process.exit(2);
});
