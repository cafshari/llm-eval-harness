// src/judge.ts
// LLM-as-judge helper.
//
// Original code written for this repo. The design is adapted from an
// illustrative example written to match a general approach (strict YES/NO
// verdict on meaning, temperature 0, timeout, one retry); it is not any
// employer's production code.
//
// The judge answers one question: does the candidate test's assertions match
// the intended behavior, by meaning, not by exact wording? Non-binary replies are recorded as invalid (null), not semantic rejections.

import * as fs from 'node:fs';
import * as path from 'node:path';

export type Verdict = 'YES' | 'NO';

export interface JudgeConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxTokens: number;
}

// Thrown for judge infrastructure problems (missing key, provider error,
// timeout, empty reply). A JudgeError is never a verdict about the test.
export class JudgeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'JudgeError';
  }
}

// The API key comes only from the environment. It is never hardcoded and
// never read from a file other than .env (loaded by src/env.ts).
export function loadJudgeConfig(): JudgeConfig {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new JudgeError(
      'OPENAI_API_KEY is not set. Copy .env.example to .env and add your key.',
    );
  }
  return {
    apiKey,
    baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
    timeoutMs: Number(process.env.JUDGE_TIMEOUT_MS ?? 20_000),
    maxTokens: Number(process.env.JUDGE_MAX_TOKENS ?? 100),
  };
}

const PROMPT_PATH = path.resolve(
  __dirname,
  '..',
  'prompts',
  'judge-prompt.md',
);

// The prompt file is the single source of truth for the version: it comes
// from the "# Judge prompt, vN" title line. The loader and the calibration
// report both read it from there, so a version bump never needs a code
// change and the report can never disagree with what actually ran.
export function loadPromptVersion(): string {
  const text = fs.readFileSync(PROMPT_PATH, 'utf8');
  const match = text.match(/^# Judge prompt, (v\d+)\s*$/m);
  if (!match) {
    throw new JudgeError(
      `Could not find a "# Judge prompt, vN" title in ${PROMPT_PATH}.`,
    );
  }
  return match[1];
}

const PROMPT_BEGIN_RE = /<!-- SYSTEM PROMPT (v\d+):BEGIN -->/;
const PROMPT_END_RE = /<!-- SYSTEM PROMPT (v\d+):END -->/;

// The system prompt lives in prompts/judge-prompt.md and is loaded from
// there, so the prompt file is the single source of truth.
export function loadSystemPrompt(): string {
  const text = fs.readFileSync(PROMPT_PATH, 'utf8');
  const version = loadPromptVersion();
  const begin = text.match(PROMPT_BEGIN_RE);
  const end = text.match(PROMPT_END_RE);
  if (
    !begin ||
    !end ||
    begin.index === undefined ||
    end.index === undefined ||
    end.index <= begin.index ||
    begin[1] !== version ||
    end[1] !== version
  ) {
    throw new JudgeError(
      `System prompt markers in ${PROMPT_PATH} do not match prompt version ${version}.`,
    );
  }
  const prompt = text.slice(begin.index + begin[0].length, end.index).trim();
  if (!prompt) {
    throw new JudgeError(`The system prompt in ${PROMPT_PATH} is empty.`);
  }
  return prompt;
}

interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

// One chat-completions call with a timeout. Throws JudgeError on any failure.
async function callChatCompletions(
  config: JudgeConfig,
  messages: ChatMessage[],
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const res = await fetch(
      `${config.baseUrl.replace(/\/$/, '')}/chat/completions`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0,
          max_tokens: config.maxTokens,
          messages,
        }),
      },
    );
    if (!res.ok) {
      throw new JudgeError(`Judge provider error: HTTP ${res.status}.`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      throw new JudgeError('Judge provider returned an empty reply.');
    }
    return content;
  } catch (err) {
    if (err instanceof JudgeError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new JudgeError(
        `Judge request timed out after ${config.timeoutMs} ms.`,
      );
    }
    throw new JudgeError(
      `Judge request failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    clearTimeout(timer);
  }
}

// First try plus one retry. If both attempts fail, the error surfaces as a
// JudgeError (infrastructure failure), not as a NO verdict.
async function callWithOneRetry(
  config: JudgeConfig,
  messages: ChatMessage[],
): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await callChatCompletions(config, messages);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export interface JudgeResult {
  verdict: Verdict | null;
  raw: string;
}

// Ask the judge whether the candidate test's assertions convey the intent.
// Accepts a YES/NO first line (case-insensitive); otherwise records null.
export async function judgeMeaning(
  intent: string,
  candidate: string,
  config: JudgeConfig = loadJudgeConfig(),
  systemPrompt: string = loadSystemPrompt(),
): Promise<JudgeResult> {
  if (!candidate?.trim()) {
    throw new JudgeError('Judge: candidate test text is missing or empty.');
  }
  if (!intent?.trim()) {
    throw new JudgeError('Judge: intent text is missing or empty.');
  }

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `Intent: ${intent}\n\nCandidate test:\n${candidate}`,
    },
  ];

  const reply = await callWithOneRetry(config, messages);
  const firstLine = reply.split('\n')[0].trim().toUpperCase();
  return { verdict: firstLine === 'YES' || firstLine === 'NO' ? firstLine : null, raw: reply };
}

// Assertion form: anything other than YES fails. Used by tests that treat the
// judge as a gate, the same way a failing unit test fails the suite.
export async function assertMeaning(
  intent: string,
  candidate: string,
): Promise<void> {
  const { verdict, raw } = await judgeMeaning(intent, candidate);
  if (verdict !== 'YES') {
    throw new Error(
      `LLM judge: expected YES, got NO.\nIntent: ${intent}\nCandidate: ${candidate}\nJudge reply: ${raw}`,
    );
  }
}
