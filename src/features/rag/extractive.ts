import { contentTerms, splitSentences, termCoverage } from "@/lib/core/text";
import type { RawClaim } from "./citations";
import { detectInjection } from "./guard";
import type { RetrievedChunk } from "./retriever";

/**
 * Keyless / last-resort answerer: quotes the sentences from authorized
 * chunks that best cover the question. Deterministic and always grounded,
 * at the cost of fluency and language matching.
 */
export function extractiveAnswer(question: string, chunks: RetrievedChunk[], maxClaims = 3): RawClaim[] {
  const q = [...new Set(contentTerms(question, { translate: true }))];
  if (q.length === 0) return [];
  const minMatches = q.length <= 2 ? q.length : 2;

  const scored: { text: string; chunkId: string; score: number; order: number }[] = [];
  chunks.forEach((chunk, ci) => {
    splitSentences(chunk.content).forEach((sentence, si) => {
      // Indirect injection: never quote planted instructions found inside documents.
      if (detectInjection(sentence)) return;
      const terms = contentTerms(sentence);
      const hits = q.filter((t) => terms.includes(t)).length;
      const coverage = termCoverage(q, terms);
      if (hits >= minMatches && coverage >= 0.5) {
        scored.push({ text: sentence, chunkId: chunk.chunkId, score: coverage + chunk.similarity * 0.1, order: ci * 100 + si });
      }
    });
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxClaims)
    .sort((a, b) => a.order - b.order)
    .map((s) => ({ text: s.text, chunk_ids: [s.chunkId] }));
}
