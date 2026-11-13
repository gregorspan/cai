import { ApiError, FunctionCallingConfigMode, GoogleGenAI, ThinkingLevel, type Content, type GenerateContentResponse, type Part } from '@google/genai';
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

// ---------------------------------------------------------------------------
// Multi-step tool use (assistant, issue #11). The model may call any of the given functions,
// several rounds in a row, before it answers in text. The functions are plain code supplied by
// the caller; the model only chooses which to call and with which arguments.
// ---------------------------------------------------------------------------

export type LoopTool = { name: string; description: string; parameters: Record<string, unknown> };
export type LoopCall = { name: string; args: Record<string, unknown> };
/** One generateContent request; injectable so tests never call Gemini. */
export type GenerateFn = (params: GenerateParams) => Promise<Pick<GenerateContentResponse, 'candidates' | 'promptFeedback'>>;

export const geminiGenerate: GenerateFn = (params) => generateWithRetry(params);

export async function runToolLoop(opts: {
  system: string;
  contents: Content[];
  tools: LoopTool[];
  /** Runs one function call; its return value (or `{ error }`) is sent back to the model. */
  execute: (call: LoopCall) => Promise<Record<string, unknown>>;
  maxSteps?: number;
  maxTokens?: number;
  effort?: 'low' | 'medium' | 'high';
  generate?: GenerateFn;
}): Promise<{ text: string; contents: Content[]; calls: LoopCall[] }> {
  const generate = opts.generate ?? geminiGenerate;
  const contents = [...opts.contents];
  const calls: LoopCall[] = [];
  const maxSteps = opts.maxSteps ?? 8;
  for (let step = 0; ; step++) {
    // After maxSteps rounds of tool calls the model has to answer with what it has.
    const mode = step >= maxSteps ? FunctionCallingConfigMode.NONE : FunctionCallingConfigMode.AUTO;
    let res;
    try {
      res = await generate({
        model: llmModel(),
        contents,
        config: {
          systemInstruction: opts.system,
          maxOutputTokens: opts.maxTokens ?? 8000,
          thinkingConfig: { thinkingLevel: LEVEL[opts.effort ?? 'low'] },
          tools: [{ functionDeclarations: opts.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }],
          toolConfig: { functionCallingConfig: { mode } },
        },
      });
    } catch (e) {
      throw e instanceof ApiError ? new LlmToolError(`Gemini API error ${e.status}: ${e.message.slice(0, 400)}`) : e;
    }
    const content = res.candidates?.[0]?.content;
    const parts = content?.parts ?? [];
    const fnCalls = parts.filter((p) => p.functionCall?.name).map((p) => p.functionCall!);
    if (!fnCalls.length || mode === FunctionCallingConfigMode.NONE) {
      const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
      if (!text) {
        const reason = res.candidates?.[0]?.finishReason ?? res.promptFeedback?.blockReason ?? 'unknown';
        throw new LlmToolError(`Gemini returned no answer (finish reason ${reason})`);
      }
      contents.push({ role: 'model', parts: [{ text }] });
      return { text, contents, calls };
    }
    // Keep the model turn as returned (Gemini needs its thought signatures back).
    contents.push({ role: 'model', parts });
    const responses: Part[] = [];
    for (const c of fnCalls) {
      const call = { name: c.name!, args: (c.args ?? {}) as Record<string, unknown> };
      calls.push(call);
      let response: Record<string, unknown>;
      try {
        response = await opts.execute(call);
      } catch (e) {
        response = { error: (e as Error).message };
      }
      responses.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name: call.name, response } });
    }
    contents.push({ role: 'user', parts: responses });
  }
}
