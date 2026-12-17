// src/runner.ts
// Calibration runner.
//
// Loads the labelled dataset (data/calibration-examples.json), runs the judge 3 times per
// example at temperature 0, and reports agreement.
//
// A pass example must get YES every time; a fail example must never get YES.
// Temperature 0 is nearly deterministic, not perfectly deterministic, so the
// three runs measure whether the prompt behaves repeatably. Repeatability is
// not accuracy: a judge can be consistently wrong, and a wrong label makes a
// matching verdict look correct. The report therefore also shows precision,
// recall, and false acceptance/rejection rates, which split agreement by
// failure direction, and the runner checks a held-out set
// (data/heldout-examples.json) of examples the rubric was not tuned on.
//
// When a run fails, fix the prompt (prompts/judge-prompt.md, bump the
// version) or fix the example (data/calibration-examples.json), never the judge output.
// A held-out failure is investigated the same way, but the prompt is not
// tuned to pass held-out examples: an example used to tune the prompt stops
// being held-out.
//
// Usage:
//   npm run eval                          full run (needs OPENAI_API_KEY)
//   npm run eval -- --structural-only    no API calls, structural checks only
//   npm run eval -- --write-calibration  also fill in docs/calibration.md
//   npm run eval -- --runs 5             five runs per example instead of three
//   npm run eval -- --heldout <path>     also run a different held-out dataset
//   npm run eval -- --data <path>        run a different dataset instead

import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadDotEnv } from './env';
import {
  JudgeError,
  judgeMeaning,
  loadJudgeConfig,
  loadPromptVersion,
  loadSystemPrompt,
  type JudgeConfig,
  type Verdict,
} from './judge';
import { computeEvaluationMetrics, formatRate, isRepeatable, type JudgeMetrics } from './metrics';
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
  verdicts: (Verdict | null)[];
  rawResponses: string[];
  structuralFailed: boolean;
  failedChecks: string[];
  allRunsAgree: boolean;
  repeatable: boolean;
  note: string;
}

interface RunReport {
  label: 'calibration' | 'held-out';
  dataPath: string;
  ranAt: string;
  model: string;
  promptVersion: string;
  runsPerExample: number;
  exampleCount: number;
  agreementCount: number;
  judgeExampleCount: number;
  repeatableCount: number;
  invalidResponses: number;
  exampleAgreement: number;
  totalRuns: number;
  correctRuns: number;
  runAgreement: number;
  pipelineMetrics: JudgeMetrics;
  judgeMetrics: JudgeMetrics;
  results: ExampleResult[];
}

const RUNS_DEFAULT = 3;
const CALIBRATION_BEGIN = '<!-- CALIBRATION RESULTS:BEGIN -->';
const CALIBRATION_END = '<!-- CALIBRATION RESULTS:END -->';
const HELDOUT_BEGIN = '<!-- HELD-OUT RESULTS:BEGIN -->';
const HELDOUT_END = '<!-- HELD-OUT RESULTS:END -->';

function parseArgs(argv: string[]): {
  dataPath: string;
  heldoutPath: string | null;
  runs: number;
  structuralOnly: boolean;
  writeCalibration: boolean;
} {
  let dataPath = path.resolve(__dirname, '..', 'data', 'calibration-examples.json');
  let heldoutPath: string | null = null;
  let runs = RUNS_DEFAULT;
  let structuralOnly = false;
  let writeCalibration = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--data' && argv[i + 1]) {
      dataPath = path.resolve(argv[++i]);
    } else if (arg === '--heldout' && argv[i + 1]) {
      heldoutPath = path.resolve(argv[++i]);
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
  return { dataPath, heldoutPath, runs, structuralOnly, writeCalibration };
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

function buildReport(
  label: 'calibration' | 'held-out',
  dataPath: string,
  results: ExampleResult[],
  runs: number,
  config: JudgeConfig,
): RunReport {
  const agreementCount = results.filter((r) => r.allRunsAgree).length;
  const totalRuns = results.length * runs;
  const correctRuns = results.reduce(
    (sum, r) => sum + r.verdicts.filter((v) => v === r.expected).length,
    0,
  );
  const { pipelineMetrics, judgeMetrics } = computeEvaluationMetrics(results);
  return {
    label,
    dataPath,
    ranAt: new Date().toISOString(),
    model: config.model,
    promptVersion: `${loadPromptVersion()} (prompts/judge-prompt.md)`,
    runsPerExample: runs,
    exampleCount: results.length,
    agreementCount,
    judgeExampleCount: results.filter((r) => !r.structuralFailed).length,
    repeatableCount: results.filter((r) => !r.structuralFailed && r.repeatable).length,
    invalidResponses: results.reduce((n, r) => n + r.verdicts.filter((v) => v === null).length, 0),
    exampleAgreement: results.length ? agreementCount / results.length : 0,
    totalRuns,
    correctRuns,
    runAgreement: totalRuns ? correctRuns / totalRuns : 0,
    pipelineMetrics,
    judgeMetrics,
    results,
  };
}

function appendMetrics(lines: string[], label: string, m: JudgeMetrics): void {
  lines.push(`### ${label}`);
  lines.push('');
  lines.push(`- Precision: ${formatRate(m.precision)} (${m.truePositives} of ${m.truePositives + m.falsePositives} predicted YES were correct)`);
  lines.push(`- Recall: ${formatRate(m.recall)} (${m.truePositives} of ${m.truePositives + m.falseNegatives} adequate tests accepted)`);
  lines.push(`- False acceptance rate: ${formatRate(m.falseAcceptanceRate)} (${m.falsePositives} of ${m.falsePositives + m.trueNegatives} inadequate tests approved)`);
  lines.push(`- False rejection rate: ${formatRate(m.falseRejectionRate)} (${m.falseNegatives} of ${m.falseNegatives + m.truePositives} adequate tests rejected)`);
  lines.push(`- Accuracy: ${formatRate(m.accuracy)} (${m.truePositives + m.trueNegatives} of ${m.total})`);
  lines.push('');
}

export function buildCalibrationMarkdown(report: RunReport): string {
  const pipeline = report.pipelineMetrics;
  const judge = report.judgeMetrics;
  const lines: string[] = [];
  lines.push(
    report.label === 'held-out'
      ? `## Held-out run: ${report.ranAt}`
      : `## Run: ${report.ranAt}`,
  );
  lines.push('');
  lines.push(`- Model: ${report.model}`);
  lines.push(`- Prompt version: ${report.promptVersion}`);
  lines.push(`- Runs per example: ${report.runsPerExample}, temperature 0`);
  lines.push(
    `- Examples agreeing on every run: ${report.agreementCount}/${report.exampleCount} ` +
      `(${(report.exampleAgreement * 100).toFixed(1)}%)`,
  );
  lines.push(
    `- Run-level agreement: ${report.correctRuns}/${report.totalRuns} ` +
      `(${(report.runAgreement * 100).toFixed(1)}%)`,
  );
  lines.push(`- ${repeatabilitySummary(report)}`);
  lines.push(`- Invalid judge responses: ${report.invalidResponses}`);
  lines.push('Counts below are repeated run outcomes, not independent examples. Invalid replies are rejected by the pipeline and excluded from judge confusion metrics; they never count as agreement.');
  appendMetrics(lines, 'Run-level pipeline metrics (structural + LLM, invalid replies rejected)', pipeline);
  appendMetrics(lines, 'Run-level LLM judge metrics (valid replies only)', judge);
  lines.push(
    'Pipeline metrics include structural rejections as NO. Judge metrics exclude ' +
      'those examples because the LLM did not evaluate them. N/A means no ' +
      'applicable denominator or no examples reached the judge. Agreement ' +
      'with labels is not proof of accuracy.',
  );
  lines.push('');
  lines.push('| id | expected | verdicts | all runs agree | judge repeatable |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const r of report.results) {
    lines.push(
      `| ${r.id} | ${r.expected} | ${r.verdicts.map((v) => v ?? 'INVALID').join(', ')} | ` +
        `${r.allRunsAgree ? 'YES' : 'NO'} | ${r.structuralFailed || report.runsPerExample < 2 ? 'n/a' : r.repeatable ? 'YES' : 'NO'} |`,
    );
  }
  lines.push('');
  const disagreements = report.results.filter((r) => !r.allRunsAgree);
  lines.push('### Disagreements');
  lines.push('');
  if (disagreements.length === 0) {
    lines.push('None. Every example gave the expected verdict on every run.');
  } else {
    for (const r of disagreements) {
      lines.push(
        `- ${r.id}: expected ${r.expected} every time, got ${r.verdicts.map((v) => v ?? 'INVALID').join(', ')}. ` +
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

function writeSection(
  text: string,
  beginMarker: string,
  endMarker: string,
  content: string,
): string | null {
  const begin = text.indexOf(beginMarker);
  const end = text.indexOf(endMarker);
  if (begin === -1 || end === -1 || end <= begin) {
    return null;
  }
  return (
    text.slice(0, begin + beginMarker.length) + '\n\n' + content + text.slice(end)
  );
}

function writeCalibration(
  report: RunReport | null,
  heldoutReport: RunReport | null,
): void {
  const calPath = path.resolve(__dirname, '..', 'docs', 'calibration.md');
  let text = fs.readFileSync(calPath, 'utf8');
  if (report) {
    const next = writeSection(
      text,
      CALIBRATION_BEGIN,
      CALIBRATION_END,
      buildCalibrationMarkdown(report),
    );
    if (next === null) {
      console.log(
        'Note: calibration markers not found in docs/calibration.md, skipping --write-calibration.',
      );
      return;
    }
    text = next;
  }
  if (heldoutReport) {
    const next = writeSection(
      text,
      HELDOUT_BEGIN,
      HELDOUT_END,
      buildCalibrationMarkdown(heldoutReport),
    );
    if (next === null) {
      console.log(
        'Note: held-out markers not found in docs/calibration.md, skipping held-out write.',
      );
    } else {
      text = next;
    }
  }
  fs.writeFileSync(calPath, text);
  console.log(`Calibration results written to ${calPath}`);
}

function runStructuralOnly(
  examples: Example[],
  label: 'calibration' | 'held-out',
): boolean {
  // Plumbing check only: dataset loads, structural checks run, no judge
  // calls are made. This mode does not produce a calibration verdict,
  // because no judge ever sees the examples.
  console.log(
    label === 'held-out'
      ? `Held-out set (${examples.length} examples):`
      : `Calibration set (${examples.length} examples):`,
  );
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
  }
  return passed === examples.length;
}

export async function runDataset(
  examples: Example[],
  runs: number,
  config: JudgeConfig,
  systemPrompt: string,
  label: 'calibration' | 'held-out',
  dataPath: string,
): Promise<RunReport> {
  const results: ExampleResult[] = [];
  for (const example of examples) {
    const structural = checkGeneratedTest(example.generatedTest, example.target);
    const verdicts: (Verdict | null)[] = [];
    const rawResponses: string[] = [];
    if (!structural.passed) {
      // A structural failure is a NO without calling the judge.
      for (let i = 0; i < runs; i++) verdicts.push('NO');
    } else {
      for (let i = 0; i < runs; i++) {
        const { verdict, raw } = await judgeMeaning(
          example.intent,
          example.generatedTest,
          config,
          systemPrompt,
        );
        verdicts.push(verdict);
        rawResponses.push(raw);
      }
    }

    const allRunsAgree = verdicts.every((v) => v === example.expectedVerdict);
    results.push({
      id: example.id,
      expected: example.expectedVerdict,
      verdicts,
      structuralFailed: !structural.passed,
      failedChecks: structural.failedChecks,
      allRunsAgree,
      repeatable: isRepeatable(verdicts),
      rawResponses,
      note: example.note,
    });

    const tag = structural.passed ? '' : ' (structural fail)';
    console.log(
      `${example.id} | expected ${example.expectedVerdict} | ` +
        `${verdicts.map((v) => v ?? 'INVALID').join(', ')} | ${allRunsAgree ? 'all runs agree' : 'DISAGREEMENT'}${tag}`,
    );
  }
  return buildReport(label, dataPath, results, runs, config);
}

function repeatabilitySummary(report: RunReport): string {
  if (report.runsPerExample < 2) {
    return 'Judge repeatability: n/a; one run does not establish repeatability.';
  }
  return `Judge repeatability: ${report.repeatableCount}/${report.judgeExampleCount} examples (` +
    `${formatRate(report.judgeExampleCount ? report.repeatableCount / report.judgeExampleCount : null)}); requires identical valid verdicts on every run.`;
}

function printReportSummary(report: RunReport): void {
  console.log(repeatabilitySummary(report));
  console.log(`Invalid judge responses: ${report.invalidResponses}. Confusion counts are run outcomes, not independent examples; pipeline rejects invalid replies, judge metrics exclude them.`);
  const prefix = report.label === 'held-out' ? 'Held-out' : 'Calibration';
  const pipeline = report.pipelineMetrics;
  const judge = report.judgeMetrics;
  console.log('');
  console.log(
    `${prefix} examples agreeing on every run: ${report.agreementCount}/${report.exampleCount} ` +
      `(${(report.exampleAgreement * 100).toFixed(1)}%)`,
  );
  console.log(
    `${prefix} run-level agreement: ${report.correctRuns}/${report.totalRuns} ` +
      `(${(report.runAgreement * 100).toFixed(1)}%)`,
  );
  for (const [label, m] of [
    ['run-level pipeline', pipeline],
    ['run-level LLM judge (valid replies only)', judge],
  ] as const) {
    console.log(
      `${prefix} ${label} metrics: precision ${formatRate(m.precision)}, ` +
        `recall ${formatRate(m.recall)}, ` +
        `false acceptance ${formatRate(m.falseAcceptanceRate)}, ` +
        `false rejection ${formatRate(m.falseRejectionRate)}, ` +
        `accuracy ${formatRate(m.accuracy)} ` +
        `(TP ${m.truePositives}, FP ${m.falsePositives}, ` +
        `TN ${m.trueNegatives}, FN ${m.falseNegatives}; n=${m.total})`,
    );
  }
}

function writeReportJson(report: RunReport, fileName: string): void {
  const resultsDir = path.resolve(__dirname, '..', 'results');
  fs.mkdirSync(resultsDir, { recursive: true });
  const resultsPath = path.join(resultsDir, fileName);
  fs.writeFileSync(resultsPath, JSON.stringify(report, null, 2));
  console.log(`Full results written to ${resultsPath}`);
}

function printFailures(
  heading: string,
  disagreements: ExampleResult[],
  fixLine: string,
): void {
  console.log('');
  console.log(
    `${heading}: ${disagreements.length} example(s) gave an invalid or disagreeing verdict:`,
  );
  for (const r of disagreements) {
    console.log(
      `- ${r.id}: expected ${r.expected} every time, got ${r.verdicts.map((v) => v ?? 'INVALID').join(', ')}.`,
    );
  }
  console.log(fixLine);
}

async function main(): Promise<void> {
  loadDotEnv();
  const {
    dataPath,
    heldoutPath: explicitHeldoutPath,
    runs,
    structuralOnly,
    writeCalibration: shouldWriteCalibration,
  } = parseArgs(process.argv.slice(2));
  const examples = loadExamples(dataPath);

  // The held-out set is examples the rubric was not tuned on. An explicit
  // --heldout path wins; otherwise data/heldout-examples.json runs
  // automatically when it exists and is non-empty.
  let heldoutPath: string | null = null;
  let heldoutExamples: Example[] | null = null;
  if (explicitHeldoutPath) {
    heldoutPath = explicitHeldoutPath;
    heldoutExamples = loadExamples(heldoutPath);
  } else {
    const defaultHeldout = path.resolve(
      __dirname,
      '..',
      'data',
      'heldout-examples.json',
    );
    if (fs.existsSync(defaultHeldout)) {
      const loaded = loadExamples(defaultHeldout);
      if (loaded.length > 0) {
        heldoutPath = defaultHeldout;
        heldoutExamples = loaded;
      } else {
        console.log('Held-out set is empty, skipping held-out check.');
      }
    } else {
      console.log('No held-out set found, skipping held-out check.');
    }
  }

  console.log(`Loaded ${examples.length} labelled examples from ${dataPath}.`);
  if (heldoutExamples && heldoutPath) {
    console.log(
      `Loaded ${heldoutExamples.length} held-out examples from ${heldoutPath}.`,
    );
  }

  if (structuralOnly) {
    console.log('Structural-only mode: no judge API calls will be made.');
    const calibrationOk = runStructuralOnly(examples, 'calibration');
    let heldoutOk = true;
    if (heldoutExamples) {
      heldoutOk = runStructuralOnly(heldoutExamples, 'held-out');
    }
    if (!calibrationOk || !heldoutOk) {
      process.exit(1);
    }
    return;
  }
  console.log(`Runs per example: ${runs}, temperature 0.`);

  const config = loadJudgeConfig();
  const systemPrompt = loadSystemPrompt();

  const report = await runDataset(
    examples,
    runs,
    config,
    systemPrompt,
    'calibration',
    dataPath,
  );
  printReportSummary(report);
  writeReportJson(report, 'latest-run.json');
  if (shouldWriteCalibration) {
    writeCalibration(report, null);
  }

  const disagreements = report.results.filter((r) => !r.allRunsAgree);
  const calibrationPassed = disagreements.length === 0;
  if (calibrationPassed) {
    console.log('');
    console.log(
      'Calibration passed: every labelled example gave the expected verdict ' +
        `${runs} out of ${runs} times.`,
    );
    console.log(
      'Note: this measures agreement with the labels and repeatability, not ' +
        'accuracy. A judge can be consistently wrong, and labels can be wrong.',
    );
  } else {
    printFailures(
      'Calibration failed',
      disagreements,
      'Fix the prompt or the example, not the judge output, then re-run.',
    );
  }

  let heldoutPassed = true;
  if (heldoutExamples && heldoutPath) {
    const heldoutReport = await runDataset(
      heldoutExamples,
      runs,
      config,
      systemPrompt,
      'held-out',
      heldoutPath,
    );
    printReportSummary(heldoutReport);
    writeReportJson(heldoutReport, 'latest-heldout-run.json');
    if (shouldWriteCalibration) {
      writeCalibration(report, heldoutReport);
    }
    const heldoutDisagreements = heldoutReport.results.filter((r) => !r.allRunsAgree);
    heldoutPassed = heldoutDisagreements.length === 0;
    if (heldoutPassed) {
      console.log(
        `Held-out check passed: every held-out example gave the expected verdict ${runs} out of ${runs} times.`,
      );
    } else {
      printFailures(
        'Held-out check failed',
        heldoutDisagreements,
        'Check the label first: a held-out failure can mean the label is ' +
          'wrong. If the prompt is genuinely at fault, fix it, but that ' +
          'example is no longer held-out once the prompt is tuned to it.',
      );
    }
  } else {
    console.log('No held-out set ran.');
  }
  if (!calibrationPassed || !heldoutPassed) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((err: unknown) => {
    if (err instanceof JudgeError) {
      console.error(`Judge error: ${err.message}`);
    } else {
      console.error(err instanceof Error ? err.message : String(err));
    }
    process.exit(2);
  });
}
