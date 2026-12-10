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
