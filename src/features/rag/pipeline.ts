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
import { retrieve } from "./retriever";
import { computeTriad, semanticSupport } from "./triad";
import type { ChatResponse, ChatTrace, SourceChunk } from "./types";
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

  const [queryVector] = await embedder.embed([req.question], "query");
  const retrieved = (
    await retrieve({ tenant: req.tenant, role: req.role, queryVector, embedder, topK: e.RAG_TOP_K })
  ).filter((c) => c.similarity >= minSimilarity);

  const trace: ChatTrace = {
    latencyMs: 0,
    mode: "extractive",
    provider: "extractive",
    model: "deterministic-extractive-v1",
    tokens: { input: 0, output: 0, estimated: true },
    rateLimit: deps.rateLimit,
    sqlPredicate: SQL_ACCESS_PREDICATE,
    sqlParams: { tenant: req.tenant, role: req.role },
    topK: e.RAG_TOP_K,
    minSimilarity,
    retrieved: retrieved.length,
    embedder: embedder.id,
    injectionSuspected,
    invalidCitationsStripped: 0,
    claimsHeld: 0,
  };

  const refuse = (refusal: ChatResponse["refusal"], sources: SourceChunk[] = []): PipelineResult => ({
    response: { status: "refused", refusal, claims: [], sources, metrics: null, trace: { ...trace, latencyMs: Date.now() - started } },
    traceInput: {},
  });

  // Deterministic block: an override attempt never reaches the model.
  if (injectionSuspected) return refuse("injection_blocked");
  if (retrieved.length === 0) return refuse("no_authorized_evidence");

  const { system, prompt } = buildPrompt(req.question, retrieved, req.lang);
  let rawClaims: RawClaim[];
  try {
    const result = await llm({ system, prompt, schema: answerSchema });
    rawClaims = result.output.status === "answered" ? result.output.claims : [];
    trace.mode = "llm";
    trace.provider = result.provider;
    trace.model = result.model;
    trace.fallbackReason = result.fallbackReason;
    trace.tokens = { input: result.usage.inputTokens, output: result.usage.outputTokens, estimated: false };
  } catch (err) {
    if (!(err instanceof NoLlmConfiguredError || err instanceof LlmUnavailableError)) throw err;
    rawClaims = extractiveAnswer(req.question, retrieved);
    if (err instanceof LlmUnavailableError) trace.fallbackReason = err.reasons.join(", ");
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

  let groundednessMethod: string | undefined;
  if (claims.length > 0 && embedder.id.startsWith("gemini:")) {
    try {
      claims = await semanticSupport(claims, retrieved, embedder);
      groundednessMethod = `mean max cosine(claim, cited chunk) with ${embedder.id}`;
    } catch {
      // Keep the lexical support computed by the validator.
    }
  }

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
    const reason = trace.claimsHeld > 0 ? "unsupported_answer" : "no_authorized_evidence";
    return { ...refuse(reason, sources), traceInput: { system, prompt } };
  }

  const metrics = await computeTriad({
    question: req.question,
    queryVector,
    claims,
    cited: retrieved.filter((_, i) => citedRefs.has(i + 1)),
    embedder,
    groundednessMethod,
  });

  return {
    response: { status: "answered", claims, sources, metrics, trace: { ...trace, latencyMs: Date.now() - started } },
    traceInput: { system, prompt },
  };
}
