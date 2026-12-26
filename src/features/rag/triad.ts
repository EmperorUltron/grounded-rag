import { cosine, type Embedder } from "@/lib/core/embeddings";
import { contentTerms, termCoverage } from "@/lib/core/text";
import type { RetrievedChunk } from "./retriever";
import type { Claim, TriadMetrics } from "./types";

const round = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 1000) / 1000;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);

/**
 * RAG Triad, computed from this request's real data. All three are
 * transparent heuristics, not an LLM judge:
 * - Context relevance: how well the cited chunks match the question.
 * - Groundedness: how well each claim is covered by the chunks it cites.
 * - Answer relevance: how close the answer is to the question.
 *
 * Costs at most one embedding call, because the chunks' vectors are already
 * stored. Without a query vector (keyword search) or when that call fails,
 * the scores fall back to shared words and cost nothing.
 */
export async function scoreAnswer(args: {
  question: string;
  queryVector?: number[];
  claims: Claim[];
  retrieved: RetrievedChunk[];
  embedder: Embedder;
}): Promise<{ claims: Claim[]; metrics: TriadMetrics; supportByMeaning: boolean }> {
  const { question, queryVector, retrieved, embedder } = args;
  let { claims } = args;
  const answerText = claims.map((c) => c.text).join(" ");
  const citedRefs = [...new Set(claims.flatMap((c) => c.refs))];

  let supportByMeaning = false;
  let groundednessMethod = "mean claim-term coverage by cited chunks";
  let answerRelevance = termCoverage(contentTerms(question, { translate: true }), contentTerms(answerText));
  let answerMethod = "query-term coverage of the answer (embedding unavailable)";

  if (queryVector) {
    // An Indonesian claim shares no words with the English chunk it cites, so a multilingual embedder scores support by meaning.
    const semantic = embedder.id.startsWith("gemini:");
    const claimTexts = semantic && claims.length > 1 ? claims.map((c) => c.text) : [];
    try {
      const [answerVector, ...rest] = await embedder.embed([answerText, ...claimTexts], "document", { maxRetries: 0, timeoutMs: 5000 });
      answerRelevance = cosine(queryVector, answerVector);
      answerMethod = `cosine(query, answer) with ${embedder.id}`;
      if (semantic) {
        const claimVectors = rest.length ? rest : [answerVector];
        claims = claims.map((c, i) => ({ ...c, support: round(Math.max(...c.refs.map((r) => cosine(claimVectors[i], retrieved[r - 1].embedding ?? [])))) }));
        supportByMeaning = true;
        groundednessMethod = `mean max cosine(claim, cited chunk) with ${embedder.id}`;
      }
    } catch {
      // Keep the word-based scores.
    }
  }

  return {
    claims,
    supportByMeaning,
    metrics: {
      contextRelevance: {
        value: round(mean(citedRefs.map((r) => retrieved[r - 1].similarity))),
        method: queryVector ? "mean cosine(query, cited chunks)" : "mean query-term coverage by cited chunks",
      },
      groundedness: { value: round(mean(claims.map((c) => c.support))), method: groundednessMethod },
      answerRelevance: { value: round(answerRelevance), method: answerMethod },
    },
  };
}
