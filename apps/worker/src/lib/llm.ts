import type { ZodType } from 'zod'
import type { Env } from '../env'
import { HttpError } from './http'

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LlmResult {
  text: string
  inputTokens: number
  outputTokens: number
  neurons: number
}

/** Run a Workers AI text model and normalise the response shape. */
const REASONING_EFFORTS = ['none', 'low', 'high', 'max']

export function normalizeReasoningEffort(value: string | undefined): string | undefined {
  const v = (value ?? '').trim().toLowerCase()
  return REASONING_EFFORTS.includes(v) ? v : undefined
}

export async function runLlm(
  env: Env,
  messages: LlmMessage[],
  opts: {
    model?: string
    maxTokens?: number
    temperature?: number
    reasoningEffort?: string
    thinking?: 'off'
  } = {},
): Promise<LlmResult> {
  const input: Record<string, unknown> = {
    messages,
    temperature: opts.temperature ?? 0.2,
    max_tokens: opts.maxTokens ?? 900,
  }
  // Reasoning models (glm-4.7-flash, deepseek-v4.1-flash, gpt-oss) default to heavy
  // thinking; short JSON tasks are faster and much cheaper with it turned off.
  const effort = normalizeReasoningEffort(opts.reasoningEffort)
  if (effort) input.reasoning_effort = effort
  if (opts.thinking === 'off') input.chat_template_kwargs = { enable_thinking: false }

  let raw: unknown
  try {
    raw = await env.AI.run(opts.model || env.LLM_MODEL, input)
  } catch {
    throw new HttpError(502, 'ai_error', 'The AI service is unavailable right now. Please try again shortly.')
  }
  const obj = (raw ?? {}) as Record<string, unknown>
  // Workers AI responses vary by model and entry point: `{ response }` (older models,
  // binding), `{ choices: [...] }` (OpenAI-style), or `{ result: { ... } }` (REST wrapper).
  const root = (obj.result && typeof obj.result === 'object' && !Array.isArray(obj.result)
    ? obj.result
    : obj) as Record<string, unknown>
  let text = ''
  if (typeof root.response === 'string') text = root.response
  else if (root.response && typeof root.response === 'object') text = JSON.stringify(root.response)
  else if (Array.isArray(root.choices)) {
    const first = root.choices[0] as { message?: { content?: unknown }; text?: unknown } | undefined
    if (first?.message && typeof first.message.content === 'string') text = first.message.content
    else if (typeof first?.text === 'string') text = first.text
  } else if (typeof root.result === 'string') text = root.result
  const usage = ((root.usage ?? obj.usage ?? {}) as Record<string, unknown>)
  return {
    text,
    inputTokens: Number(usage.prompt_tokens ?? usage.input_tokens ?? 0) || 0,
    outputTokens: Number(usage.completion_tokens ?? usage.output_tokens ?? 0) || 0,
    neurons: Number(usage.neurons ?? 0) || 0,
  }
}

/** Pull the first JSON object out of a model reply (tolerates code fences and chatter). */
export function extractJson(text: string): unknown {
  const trimmed = (text ?? '').trim()
  if (!trimmed) throw new Error('empty reply')
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced ? fenced[1].trim() : trimmed
  try {
    return JSON.parse(candidate)
  } catch {
    // fall through to brace slicing
  }
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(candidate.slice(start, end + 1))
    } catch {
      // fall through
    }
  }
  throw new Error('no JSON object found')
}

export interface JsonRunResult<T> {
  data: T
  inputTokens: number
  outputTokens: number
  neurons: number
  attempts: number
}

/**
 * Ask the model for a JSON object matching `schema`. If parsing or validation fails, send
 * one repair turn with the validation error and try again. Throws a 502 HttpError if the
 * model still does not comply.
 */
export async function runJson<T>(
  env: Env,
  args: {
    system: string
    user: string
    schema: ZodType<T>
    model?: string
    reasoningEffort?: string
    thinking?: 'off'
    maxTokens?: number
    retries?: number
  },
): Promise<JsonRunResult<T>> {
  const messages: LlmMessage[] = [
    { role: 'system', content: args.system },
    { role: 'user', content: args.user },
  ]
  const maxAttempts = 1 + (args.retries ?? 1)
  let totalIn = 0
  let totalOut = 0
  let totalNeurons = 0
  let lastError = ''

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await runLlm(env, messages, {
      model: args.model,
      maxTokens: args.maxTokens,
      reasoningEffort: args.reasoningEffort,
      thinking: args.thinking,
    })
    totalIn += res.inputTokens
    totalOut += res.outputTokens
    totalNeurons += res.neurons
    try {
      const parsed = extractJson(res.text)
      const checked = args.schema.safeParse(parsed)
      if (checked.success) {
        return {
          data: checked.data,
          inputTokens: totalIn,
          outputTokens: totalOut,
          neurons: totalNeurons,
          attempts: attempt,
        }
      }
      lastError = checked.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ')
        .slice(0, 300)
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'invalid JSON'
    }
    if (attempt < maxAttempts) {
      messages.push({ role: 'assistant', content: res.text.slice(0, 2000) })
      messages.push({
        role: 'user',
        content:
          `Your previous reply could not be used (${lastError}). ` +
          'Reply again with ONLY one valid JSON object matching the required shape — no markdown fences, no commentary.',
      })
    }
  }

  throw new HttpError(502, 'ai_invalid_response', 'The AI returned an unexpected answer. Please try again.', {
    detail: lastError.slice(0, 160),
  })
}
