import { ApiError, FunctionCallingConfigMode, GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import type { z } from 'zod';
import { optionalEnv, requireEnv } from '@/lib/env';

/**
 * LLM helper (Google Gemini) for forced tool calls.
 * The model can only answer by calling the given function (mode ANY + allowedFunctionNames);
 * its arguments are validated with zod and the call is retried once if they are invalid.
 * The LLM only searches and matches; it never produces numbers used in the calculation.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const llmModel = () => optionalEnv('GEMINI_MODEL') ?? DEFAULT_GEMINI_MODEL;

let client: GoogleGenAI | null = null;

// ---------------------------------------------------------------------------
// Rate limiting: GEMINI_RPM requests per minute per process (free tier: 5), and
// on 429 wait for the server's suggested retry delay. Per-day quota errors fail fast.
// ---------------------------------------------------------------------------
const g = globalThis as unknown as { __geminiQueue?: Promise<void> };
const MAX_429_RETRIES = 6;

function minIntervalMs() {
  const rpm = Number(optionalEnv('GEMINI_RPM') ?? 0);
  return rpm > 0 ? Math.ceil(60_000 / rpm) + 250 : 0;
}

/** Serializes request starts so they are at least 60 s / GEMINI_RPM apart. */
async function rateLimitSlot() {
  const gap = minIntervalMs();
  if (!gap) return;
  const prev = g.__geminiQueue ?? Promise.resolve();
  let release!: () => void;
  g.__geminiQueue = new Promise<void>((r) => (release = r));
  await prev;
  setTimeout(release, gap);
}

export function retryDelayMs(message: string): number | null {
  if (/per ?day|PerDay|daily/i.test(message)) return null; // daily quota: waiting does not help
  const m = message.match(/retry in ([\d.]+)s/i) ?? message.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
  return m ? Math.ceil(Number(m[1]) * 1000) + 1000 : 30_000;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function getClient() {
  client ??= new GoogleGenAI({ apiKey: requireEnv('GEMINI_API_KEY') });
  return client;
}

/** JSON schema for the function parameters (all properties required, no extra properties). */
export type JsonSchema = { type: 'object'; properties: Record<string, unknown>; required: string[]; additionalProperties?: boolean };

export type ToolSpec<T> = {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  schema: z.ZodType<T>;
};

/** Plain text, or a PDF plus an instruction. */
export type LlmContent = string | { pdfBase64: string; text: string };

export class LlmToolError extends Error {}

const LEVEL = { low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH } as const;

function toParts(content: LlmContent): Part[] {
  if (typeof content === 'string') return [{ text: content }];
  return [{ inlineData: { mimeType: 'application/pdf', data: content.pdfBase64 } }, { text: content.text }];
}

export async function callTool<T>(opts: {
  system: string;
  content: LlmContent;
  tool: ToolSpec<T>;
  maxTokens?: number;
  effort?: 'low' | 'medium' | 'high';
}): Promise<T> {
  const { tool } = opts;
  let lastProblem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const parts = toParts(opts.content);
    if (attempt > 0) parts.push({ text: `Your previous ${tool.name} call was invalid (${lastProblem}). Call ${tool.name} again with valid arguments.` });
    let res;
    try {
      res = await generateWithRetry({
        model: llmModel(),
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: opts.system,
          maxOutputTokens: opts.maxTokens ?? 8000,
          thinkingConfig: { thinkingLevel: LEVEL[opts.effort ?? 'medium'] },
          tools: [{ functionDeclarations: [{ name: tool.name, description: tool.description, parametersJsonSchema: tool.inputSchema }] }],
          toolConfig: { functionCallingConfig: { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: [tool.name] } },
        },
      });
    } catch (e) {
      throw e instanceof ApiError ? new LlmToolError(`Gemini API error ${e.status}: ${e.message.slice(0, 400)}`) : e;
    }
    const call = res.functionCalls?.find((c) => c.name === tool.name);
    if (!call) {
      const reason = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? 'unknown';
      lastProblem = `no ${tool.name} call (finish reason ${reason})`;
      continue;
    }
    const parsed = tool.schema.safeParse(call.args ?? {});
    if (parsed.success) return parsed.data;
    lastProblem = parsed.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join('; ');
  }
  throw new LlmToolError(`Gemini did not return a valid ${tool.name} call: ${lastProblem}`);
}

type GenerateParams = Parameters<GoogleGenAI['models']['generateContent']>[0];

async function generateWithRetry(params: GenerateParams) {
  for (let i = 0; ; i++) {
    await rateLimitSlot();
    try {
      return await getClient().models.generateContent(params);
    } catch (e) {
      if (!(e instanceof ApiError) || i >= MAX_429_RETRIES) throw e;
      if (e.status === 429) {
        const wait = retryDelayMs(e.message);
        if (wait === null) throw e;
        await sleep(Math.min(wait, 90_000));
      } else if (e.status >= 500) {
        await sleep(2000 * (i + 1));
      } else throw e;
    }
  }
}
