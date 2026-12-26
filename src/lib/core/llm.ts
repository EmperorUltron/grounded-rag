import { APICallError, generateText, Output, RetryError } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { z } from "zod";
import { env } from "./env";

export type ProviderName = "gemini" | "groq";

export interface StructuredRequest<T> {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** Provider to try first. Default: Gemini. */
  prefer?: ProviderName;
}

export interface StructuredResult<T> {
  output: T;
  provider: ProviderName;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
  /** Set when the first provider failed and the other one answered instead. */
  fallbackReason?: string;
}

/** Any function with this shape can stand in for the router (tests inject one). */
export type StructuredGenerator = <T>(req: StructuredRequest<T>) => Promise<StructuredResult<T>>;

export class NoLlmConfiguredError extends Error {
  constructor() {
    super("No LLM provider is configured");
    this.name = "NoLlmConfiguredError";
  }
}

export class LlmUnavailableError extends Error {
  readonly reasons: string[];
  constructor(reasons: string[]) {
    super(`All LLM providers failed: ${reasons.join("; ")}`);
    this.name = "LlmUnavailableError";
    this.reasons = reasons;
  }
}

/** Short, non-sensitive reason used for the fallback badge and traces. */
export function failureReason(err: unknown): string {
  const inner = RetryError.isInstance(err) ? err.lastError : err;
  if (APICallError.isInstance(inner)) {
    if (inner.statusCode === 429) return "rate_limited_429";
    if (inner.statusCode && inner.statusCode >= 500) return `upstream_${inner.statusCode}`;
    return `api_error_${inner.statusCode ?? "unknown"}`;
  }
  if (inner instanceof Error && (inner.name === "TimeoutError" || inner.name === "AbortError")) return "timeout";
  if (inner instanceof Error && inner.name.includes("NoObjectGenerated")) return "invalid_json";
  return "error";
}

/**
 * Gemini first unless `prefer` says otherwise; on any failure (429, timeout,
 * 5xx, 404, unusable JSON), the other provider.
 * Throws NoLlmConfiguredError / LlmUnavailableError so the caller can
 * degrade to the deterministic extractive answerer.
 */
export const generateStructured: StructuredGenerator = async <T,>(req: StructuredRequest<T>) => {
  const e = env();
  const attempts: { provider: ProviderName; model: string; run: (maxRetries: number) => ReturnType<typeof generateText> }[] = [];
  const common = {
    system: req.system,
    prompt: req.prompt,
    output: Output.object({ schema: req.schema }),
    maxOutputTokens: e.MAX_OUTPUT_TOKENS,
    temperature: 0,
  };

  if (e.GOOGLE_GENERATIVE_AI_API_KEY) {
    const google = createGoogleGenerativeAI({ apiKey: e.GOOGLE_GENERATIVE_AI_API_KEY });
    attempts.push({
      provider: "gemini",
      model: e.GEMINI_MODEL,
      run: (maxRetries) =>
        generateText({
          ...common,
          model: google(e.GEMINI_MODEL),
          maxRetries,
          abortSignal: AbortSignal.timeout(e.LLM_TIMEOUT_MS),
          providerOptions: /^gemini-[3-9]/.test(e.GEMINI_MODEL)
            ? { google: { thinkingConfig: { thinkingLevel: e.GEMINI_THINKING_LEVEL } } }
            : undefined,
        }),
    });
  }
  if (e.GROQ_API_KEY) {
    const groq = createGroq({ apiKey: e.GROQ_API_KEY });
    attempts.push({
      provider: "groq",
      model: e.GROQ_MODEL,
      run: (maxRetries) => generateText({ ...common, model: groq(e.GROQ_MODEL), maxRetries, abortSignal: AbortSignal.timeout(e.LLM_TIMEOUT_MS) }),
    });
  }
  if (attempts.length === 0) throw new NoLlmConfiguredError();
  if (req.prefer) attempts.sort((a, b) => Number(b.provider === req.prefer) - Number(a.provider === req.prefer));

  const reasons: string[] = [];
  for (const [i, attempt] of attempts.entries()) {
    try {
      // Switching provider is faster than waiting out a rate limit, so only the last one retries.
      const result = await attempt.run(i === attempts.length - 1 ? 1 : 0);
      return {
        output: result.output as T,
        provider: attempt.provider,
        model: attempt.model,
        usage: {
          inputTokens: result.usage.inputTokens ?? 0,
          outputTokens: result.usage.outputTokens ?? 0,
        },
        fallbackReason: reasons.length ? `${reasons[0]}` : undefined,
      };
    } catch (err) {
      // Any primary failure (429, timeout, 5xx, retired model 404, bad JSON) tries the next provider.
      reasons.push(`${attempt.provider}:${failureReason(err)}`);
    }
  }
  throw new LlmUnavailableError(reasons);
};
