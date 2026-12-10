const test = require('node:test');
const assert = require('node:assert/strict');
const { computeEvaluationMetrics } = require('../dist/metrics.js');

test('separates end-to-end pipeline metrics from LLM-only metrics', () => {
  const results = [
    { expected: 'NO', verdicts: ['NO', 'NO'], structuralFailed: true },
    { expected: 'NO', verdicts: ['YES', 'YES'], structuralFailed: false },
    { expected: 'YES', verdicts: ['YES', 'YES'], structuralFailed: false },
  ];

  const { pipelineMetrics, judgeMetrics } = computeEvaluationMetrics(results);

  assert.equal(pipelineMetrics.total, 6);
  assert.equal(pipelineMetrics.trueNegatives, 2);
  assert.equal(pipelineMetrics.falsePositives, 2);
  assert.equal(pipelineMetrics.truePositives, 2);
  assert.equal(pipelineMetrics.precision, 0.5);

  assert.equal(judgeMetrics.total, 4);
  assert.equal(judgeMetrics.trueNegatives, 0);
  assert.equal(judgeMetrics.falsePositives, 2);
  assert.equal(judgeMetrics.truePositives, 2);
  assert.equal(judgeMetrics.precision, 0.5);
  assert.equal(judgeMetrics.falseAcceptanceRate, 1);
});

test('returns N/A metrics when no examples reached the LLM judge', () => {
  const { pipelineMetrics, judgeMetrics } = computeEvaluationMetrics([
    { expected: 'NO', verdicts: ['NO', 'NO'], structuralFailed: true },
  ]);

  assert.equal(pipelineMetrics.total, 2);
  assert.equal(judgeMetrics.total, 0);
  assert.equal(judgeMetrics.precision, null);
  assert.equal(judgeMetrics.recall, null);
  assert.equal(judgeMetrics.falseAcceptanceRate, null);
  assert.equal(judgeMetrics.falseRejectionRate, null);
  assert.equal(judgeMetrics.accuracy, null);
});

test('invalid replies fail closed only in pipeline metrics', () => {
  const { pipelineMetrics, judgeMetrics } = computeEvaluationMetrics([
    { expected: 'NO', verdicts: [null, 'YES'], structuralFailed: false },
    { expected: 'YES', verdicts: [null], structuralFailed: false },
  ]);
  assert.equal(pipelineMetrics.total, 3);
  assert.equal(pipelineMetrics.trueNegatives, 1);
  assert.equal(pipelineMetrics.falseNegatives, 1);
  assert.equal(judgeMetrics.total, 1);
  assert.equal(judgeMetrics.falsePositives, 1);
  assert.equal(judgeMetrics.accuracy, 0);
  assert.equal(computeEvaluationMetrics([
    { expected: 'NO', verdicts: [null], structuralFailed: false },
  ]).judgeMetrics.accuracy, null);
});

test('repeatability requires identical valid replies, independently of labels', () => {
  const { isRepeatable } = require('../dist/metrics.js');
  assert.equal(isRepeatable(['NO', 'NO']), true);
  assert.equal(isRepeatable(['YES', 'NO']), false);
  assert.equal(isRepeatable([null, null]), false);
  assert.equal(isRepeatable([]), false);
});

test('runner preserves raw replies and separates agreement, repeatability, and invalid output', async (t) => {
  const { runDataset, buildCalibrationMarkdown } = require('../dist/runner.js');
  const replies = ['NO\nWrong but consistent', 'no', 'MAYBE', 'YES'];
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: replies[calls++] } }] }),
  }));
  const example = { target: 'f', intent: 'f returns 1', generatedTest: 'expect(f()).toBe(1)', note: '' };
  const report = await runDataset([
    { ...example, id: 'wrong', expectedVerdict: 'YES' },
    { ...example, id: 'invalid', expectedVerdict: 'NO' },
    { ...example, id: 'structural', expectedVerdict: 'NO', generatedTest: '' },
  ], 2, { apiKey: 'mock', baseUrl: 'https://mock.invalid', model: 'mock', timeoutMs: 1000, maxTokens: 10 }, 'mock prompt', 'calibration', 'mock');
  assert.equal(calls, 4);
  assert.equal(report.results[0].repeatable, true);
  assert.equal(report.results[0].allRunsAgree, false);
  assert.deepEqual(report.results[1].verdicts, [null, 'YES']);
  assert.deepEqual(report.results[1].rawResponses, ['MAYBE', 'YES']);
  assert.deepEqual(report.results[2].rawResponses, []);
  assert.equal(report.repeatableCount, 1);
  assert.equal(report.judgeExampleCount, 2);
  assert.equal(report.agreementCount, 1);
  assert.equal(report.correctRuns, 2);
  assert.equal(report.invalidResponses, 1);
  assert.equal(report.judgeMetrics.total, 3);
  const markdown = buildCalibrationMarkdown(report);
  assert.match(markdown, /Run-level LLM judge metrics/);
  assert.match(markdown, /Judge repeatability: 1\/2/);
  assert.match(markdown, /INVALID, YES/);
  assert.match(markdown, /Invalid judge responses: 1/);
  assert.match(markdown, /\| wrong \| YES \| NO, NO \| NO \| YES \|/);
  const singleRunMarkdown = buildCalibrationMarkdown({ ...report, runsPerExample: 1 });
  const tableRows = singleRunMarkdown.split('\n').filter((line) => /^\| (wrong|invalid|structural) \|/.test(line));
  assert.equal(tableRows.length, 3);
  for (const row of tableRows) assert.match(row, /\| n\/a \|$/);
  assert.match(singleRunMarkdown, /Judge repeatability: n\/a; one run does not establish repeatability/);
});
