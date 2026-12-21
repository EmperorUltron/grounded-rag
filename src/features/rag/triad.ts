import { cosine, type Embedder } from "@/lib/core/embeddings";
import { contentTerms, termCoverage } from "@/lib/core/text";
import type { RetrievedChunk } from "./retriever";
import type { Claim, TriadMetrics } from "./types";

const round = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 1000) / 1000;

/**
 * RAG Triad, computed from this request's real data. All three are
 * transparent heuristics (no LLM judge, so no extra quota is spent):
 * - Context relevance: mean cosine similarity between the query and the cited chunks.
 * - Groundedness: mean share of each claim's content terms found in its cited chunks.
 * - Answer relevance: cosine similarity between the query and answer embeddings
 *   (falls back to query-term coverage if the embedding call fails).
 */
export async function computeTriad(args: {
  question: string;
  queryVector: number[];
  claims: Claim[];
  cited: RetrievedChunk[];
  embedder: Embedder;
  groundednessMethod?: string;
}): Promise<TriadMetrics> {
  const { question, queryVector, claims, cited, embedder } = args;
  const contextRelevance = cited.length ? cited.reduce((s, c) => s + c.similarity, 0) / cited.length : 0;
  const groundedness = claims.length ? claims.reduce((s, c) => s + c.support, 0) / claims.length : 0;

  const answerText = claims.map((c) => c.text).join(" ");
  let answerRelevance: number;
  let answerMethod: string;
  try {
    const [answerVector] = await embedder.embed([answerText], "query");
    answerRelevance = cosine(queryVector, answerVector);
    answerMethod = `cosine(query, answer) with ${embedder.id}`;
  } catch {
    answerRelevance = termCoverage(contentTerms(question, { translate: true }), contentTerms(answerText));
    answerMethod = "query-term coverage of the answer (embedding unavailable)";
  }

  return {
    contextRelevance: { value: round(contextRelevance), method: "mean cosine(query, cited chunks)" },
    groundedness: { value: round(groundedness), method: args.groundednessMethod ?? "mean claim-term coverage by cited chunks" },
    answerRelevance: { value: round(answerRelevance), method: answerMethod },
  };
}

/**
 * Cross-lingual support: with a multilingual embedder (Gemini), an
 * Indonesian claim citing an English chunk has no shared terms, so lexical
 * coverage would read as unsupported. Support becomes the best cosine
 * similarity between the claim and the chunks it cites.
 */
export async function semanticSupport(claims: Claim[], retrieved: RetrievedChunk[], embedder: Embedder): Promise<Claim[]> {
  const citedRefs = [...new Set(claims.flatMap((c) => c.refs))];
  const texts = [...claims.map((c) => c.text), ...citedRefs.map((r) => retrieved[r - 1].content)];
  const vectors = await embedder.embed(texts, "document");
  const chunkVec = new Map(citedRefs.map((r, i) => [r, vectors[claims.length + i]]));
  return claims.map((c, i) => ({
    ...c,
    support: round(Math.max(...c.refs.map((r) => cosine(vectors[i], chunkVec.get(r)!)))),
  }));
}
