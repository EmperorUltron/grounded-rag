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
    groundedness: { value: round(groundedness), method: "mean claim-term coverage by cited chunks" },
    answerRelevance: { value: round(answerRelevance), method: answerMethod },
  };
}
