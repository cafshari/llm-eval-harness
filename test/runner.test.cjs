const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const cases = [
  { name: 'both sets agree', replies: ['YES', 'YES'], status: 0, heldout: true },
  { name: 'calibration disagrees', replies: ['NO', 'YES'], status: 1, heldout: true },
  { name: 'held-out disagrees', replies: ['YES', 'NO'], status: 1, heldout: true },
  { name: 'calibration API error', replies: ['error', 'error'], status: 2, heldout: false },
  { name: 'missing API key', replies: [], status: 2, heldout: false },
];

for (const scenario of cases) {
  test(`evaluation CLI handles ${scenario.name}`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-cli-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.cpSync(path.join(__dirname, '../dist'), path.join(dir, 'dist'), { recursive: true });
    fs.cpSync(path.join(__dirname, '../prompts'), path.join(dir, 'prompts'), { recursive: true });

    const calibration = path.join(dir, 'calibration.json');
    const heldout = path.join(dir, 'heldout.json');
    for (const [file, id] of [[calibration, 'calibration'], [heldout, 'heldout']]) {
      fs.writeFileSync(file, JSON.stringify([{
        id, target: 'f', intent: `${id}: f returns 1`,
        generatedTest: 'expect(f()).toBe(1)', expectedVerdict: 'YES', note: '',
      }]));
    }

    const mock = path.join(dir, 'mock-fetch.cjs');
    fs.writeFileSync(mock, `
      const replies = JSON.parse(process.env.EVAL_TEST_REPLIES);
      globalThis.fetch = async (_url, options) => {
        const { messages } = JSON.parse(options.body);
        console.log('Mock request', messages[1].content.split(': ')[1]);
        const reply = replies.shift();
        if (!reply || reply === 'error') return { ok: false, status: 503 };
        return { ok: true, json: async () => ({ choices: [{ message: { content: reply } }] }) };
      };
    `);
    const result = spawnSync(process.execPath, [
      '--require', mock, path.join(dir, 'dist/runner.js'),
      '--data', calibration, '--heldout', heldout, '--runs', '1',
    ], {
      encoding: 'utf8',
      env: {
        ...process.env,
        OPENAI_API_KEY: scenario.replies.length ? 'mock' : '',
        OPENAI_BASE_URL: 'https://mock.invalid',
        EVAL_TEST_REPLIES: JSON.stringify(scenario.replies),
      },
    });
    assert.ifError(result.error);
    assert.equal(result.status, scenario.status, result.stdout + result.stderr);
    assert.equal((result.stdout.match(/Mock request /g) ?? []).length, scenario.replies.length);
    assert.equal(fs.existsSync(path.join(dir, 'results/latest-run.json')), scenario.status !== 2);
    assert.equal(fs.existsSync(path.join(dir, 'results/latest-heldout-run.json')), scenario.heldout);
    if (!scenario.heldout) assert.doesNotMatch(result.stdout, /Mock request heldout/);
  });
}
