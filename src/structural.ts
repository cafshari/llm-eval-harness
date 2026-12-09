// src/structural.ts
// Cheap, deterministic checks that run before the judge is called. The judge
// is only for questions of meaning; anything a regex can answer should never
// cost an API call. A generated test that fails a structural check is a NO
// without the judge ever being asked.
//
// This is also one of the mitigations for verbosity bias: a long, confident
// test that never actually asserts anything fails here, no matter how
// polished it looks.

export interface StructuralResult {
  passed: boolean;
  failedChecks: string[];
}

export function checkGeneratedTest(
  generatedTest: string,
  target: string,
): StructuralResult {
  const failedChecks: string[] = [];

  if (!generatedTest || !generatedTest.trim()) {
    failedChecks.push('generated test is empty');
    return { passed: false, failedChecks };
  }

  if (!/expect\s*\(|assert\s*\(/.test(generatedTest)) {
    failedChecks.push(
      'no assertion found (expected expect(...) or assert(...))',
    );
  }

  if (target && !generatedTest.includes(target)) {
    failedChecks.push(
      `does not reference the function under test (${target})`,
    );
  }

  return { passed: failedChecks.length === 0, failedChecks };
}
