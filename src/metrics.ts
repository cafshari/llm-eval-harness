// src/metrics.ts
// Confusion-matrix metrics for judge verdicts.
//
// The calibration report used to show only agreement rates: how often the
// judge's verdict matched the label, and how stable it was across runs.
// Agreement is not accuracy. A judge can be consistently wrong, and a wrong
// label makes a matching verdict look correct. These metrics split agreement
// by failure direction, so the two failure modes are visible separately:
// approving an inadequate test (false accept) is worse for a test-generation
// gate than rejecting an adequate one (false reject).
//
// Metrics are computed over the pipeline's final verdicts (judge verdicts,
// plus NO from the structural short-circuit). A rate is null when its
// denominator is zero, so a dataset with no expected NO, for example, reports
// no false acceptance rate instead of a misleading number.

import type { Verdict } from './judge';

export interface ConfusionCounts {
  truePositives: number;
  falsePositives: number;
  trueNegatives: number;
  falseNegatives: number;
  total: number;
}

export interface JudgeMetrics extends ConfusionCounts {
  precision: number | null;
  recall: number | null;
  falseAcceptanceRate: number | null;
  falseRejectionRate: number | null;
  accuracy: number | null;
}

export function computeMetrics(
  pairs: Array<{ expected: Verdict; verdict: Verdict }>,
): JudgeMetrics {
  let truePositives = 0;
  let falsePositives = 0;
  let trueNegatives = 0;
  let falseNegatives = 0;
  for (const { expected, verdict } of pairs) {
    if (expected === 'YES' && verdict === 'YES') truePositives++;
    else if (expected === 'NO' && verdict === 'YES') falsePositives++;
    else if (expected === 'NO' && verdict === 'NO') trueNegatives++;
    else falseNegatives++;
  }
  const total = pairs.length;
  const predictedYes = truePositives + falsePositives;
  const actualYes = truePositives + falseNegatives;
  const actualNo = falsePositives + trueNegatives;
  return {
    truePositives,
    falsePositives,
    trueNegatives,
    falseNegatives,
    total,
    precision: predictedYes ? truePositives / predictedYes : null,
    recall: actualYes ? truePositives / actualYes : null,
    falseAcceptanceRate: actualNo ? falsePositives / actualNo : null,
    falseRejectionRate: actualYes ? falseNegatives / actualYes : null,
    accuracy: total ? (truePositives + trueNegatives) / total : null,
  };
}

export function formatRate(rate: number | null): string {
  return rate === null ? 'n/a' : `${(rate * 100).toFixed(1)}%`;
}
