import { env } from "@/lib/core/env";
import { getEmbedder, type Embedder } from "@/lib/core/embeddings";
import {
  generateStructured,
  LlmUnavailableError,
  NoLlmConfiguredError,
  type StructuredGenerator,
} from "@/lib/core/llm";
import type { RateLimitResult } from "@/lib/core/rate-limit";
import { validateClaims, type RawClaim } from "./citations";
import { SQL_ACCESS_PREDICATE, type ChatRequest } from "./domain";
import { extractiveAnswer } from "./extractive";
import { answerSchema, buildPrompt, detectInjection } from "./guard";
import { retrieve, retrieveByKeyword, type RetrievedChunk } from "./retriever";
import { scoreAnswer } from "./triad";
import type { ChatResponse, ChatTrace, RefusalReason, SourceChunk } from "./types";
import { verifyClaims } from "./verify";

export interface PipelineDeps {
  llm?: StructuredGenerator;
  embedder?: Embedder;
  rateLimit: Pick<RateLimitResult, "limit" | "remaining" | "backend">;
}

export interface PipelineResult {
  response: ChatResponse;
  /** For tracing only; never sent to the client. */
  traceInput: { system?: string; prompt?: string };
}

const estimateTokens = (text: string) => Math.ceil(text.length / 4);

export function minSimilarityFor(embedder: Embedder): number {
  const override = env().RAG_MIN_SIMILARITY;
  if (override !== undefined) return override;
  return embedder.id.startsWith("gemini:") ? 0.45 : 0.1;
}

export async function answerQuestion(req: ChatRequest, deps: PipelineDeps): Promise<PipelineResult> {
  const started = Date.now();
  const e = env();
  const embedder = deps.embedder ?? getEmbedder();
  const llm = deps.llm ?? generateStructured;
  const minSimilarity = minSimilarityFor(embedder);
  const injectionSuspected = detectInjection(req.question);

  const trace: ChatTrace = {
    latencyMs: 0,
    mode: "none",
    provider: "none",
    model: "-",
    tokens: { input: 0, output: 0, estimated: true },
    rateLimit: deps.rateLimit,
    sqlPredicate: SQL_ACCESS_PREDICATE,
    sqlParams: { tenant: req.tenant, role: req.role },
    search: "none",
    topK: e.RAG_TOP_K,
    minSimilarity,
    retrieved: 0,
    embedder: embedder.id,
    injectionSuspected,
    invalidCitationsStripped: 0,
    claimsHeld: 0,
    supportByMeaning: false,
  };

  const refuse = (refusal: ChatResponse["refusal"], sources: SourceChunk[] = []): PipelineResult => ({
    response: { status: "refused", refusal, partial: false, claims: [], sources, metrics: null, trace: { ...trace, latencyMs: Date.now() - started } },
    traceInput: {},
  });

  // Deterministic block: an override attempt reaches no model at all, not even the embedder.
  if (injectionSuspected) return refuse("injection_blocked");

  let queryVector: number[] | undefined;
  try {
    [queryVector] = await embedder.embed([req.question], "query", { maxRetries: 1, timeoutMs: 8000 });
  } catch (err) {
    // Out of quota or down: search by keyword instead of failing the question.
    console.warn("[embedding unavailable]", err instanceof Error ? err.name : "unknown error");
  }
  const scope = { tenant: req.tenant, role: req.role, topK: e.RAG_TOP_K };
  const retrieved: RetrievedChunk[] = queryVector
    ? (await retrieve({ ...scope, queryVector, embedder })).filter((c) => c.similarity >= minSimilarity)
    : await retrieveByKeyword({ ...scope, question: req.question });
  trace.search = queryVector ? "semantic" : "keyword";
  trace.retrieved = retrieved.length;
  // Keyword search misses synonyms, so it cannot claim that the documents have no answer.
  let noEvidence: RefusalReason = queryVector ? "no_authorized_evidence" : "limited_service";
  if (retrieved.length === 0) return refuse(noEvidence);

  const { system, prompt } = buildPrompt(req.question, retrieved, req.lang);
  let rawClaims: RawClaim[];
  let partial = false;
  try {
    const result = await llm({ system, prompt, schema: answerSchema });
    rawClaims = result.output.status === "answered" ? result.output.claims : [];
    partial = result.output.partial;
    trace.mode = "llm";
    trace.provider = result.provider;
    trace.model = result.model;
    trace.fallbackReason = result.fallbackReason;
    trace.tokens = { input: result.usage.inputTokens, output: result.usage.outputTokens, estimated: false };
  } catch (err) {
    if (!(err instanceof NoLlmConfiguredError || err instanceof LlmUnavailableError)) throw err;
    rawClaims = extractiveAnswer(req.question, retrieved);
    trace.mode = "extractive";
    trace.provider = "extractive";
    trace.model = "deterministic-extractive-v1";
    if (err instanceof LlmUnavailableError) {
      trace.fallbackReason = err.reasons.join(", ");
      // Quoting only finds sentences that share the question's words, so a miss proves nothing either.
      noEvidence = "limited_service";
    }
    trace.tokens = {
      input: estimateTokens(system + prompt),
      output: estimateTokens(rawClaims.map((c) => c.text).join(" ")),
      estimated: true,
    };
  }

  const validated = validateClaims(rawClaims, retrieved, req.question);
  let claims = validated.claims;
  if (trace.mode === "llm") {
    if (claims.length > 0) ({ claims, checkedBy: trace.checkedBy } = await verifyClaims(claims, retrieved, llm));
  } else {
    // Quoted word for word from the chunk, so there is nothing to double-check.
    claims = claims.map((c) => ({ ...c, verified: true }));
  }
  trace.invalidCitationsStripped = validated.invalidStripped;
  trace.claimsHeld = validated.figuresHeld + validated.claims.length - claims.length;
  const citedRefs = new Set(claims.flatMap((c) => c.refs));

  const sources: SourceChunk[] = retrieved.map((c, i) => ({
    ref: i + 1,
    chunkId: c.chunkId,
    documentId: c.documentId,
    title: c.title,
    section: c.section,
    content: c.content,
    similarity: Math.round(c.similarity * 1000) / 1000,
    cited: citedRefs.has(i + 1),
  }));

  if (claims.length === 0) {
    // Passages that do not answer the question would look like evidence, so they are only returned with a held-back answer.
    const refusal = trace.claimsHeld > 0 ? refuse("unsupported_answer", sources) : refuse(noEvidence);
    return { ...refusal, traceInput: { system, prompt } };
  }

  const scored = await scoreAnswer({ question: req.question, queryVector, claims, retrieved, embedder });
  trace.supportByMeaning = scored.supportByMeaning;

  return {
    response: { status: "answered", partial, claims: scored.claims, sources, metrics: scored.metrics, trace: { ...trace, latencyMs: Date.now() - started } },
    traceInput: { system, prompt },
  };
}
