import { contentTerms, termCoverage } from "@/lib/core/text";
import type { RetrievedChunk } from "./retriever";
import type { Claim } from "./types";

export interface RawClaim {
  text: string;
  chunk_ids: string[];
}

export interface ValidationResult {
  claims: Claim[];
  citedChunkIds: string[];
  invalidStripped: number;
}

/**
 * Deterministic citation check (LLM07): a citation counts only if it names
 * a chunk that this request retrieved under the caller's access scope.
 * Claims left with no valid citation are dropped, never shown uncited.
 */
export function validateClaims(raw: RawClaim[], retrieved: RetrievedChunk[]): ValidationResult {
  const byId = new Map(retrieved.map((c, i) => [c.chunkId, { chunk: c, ref: i + 1 }]));
  const claims: Claim[] = [];
  const cited = new Set<string>();
  let invalidStripped = 0;

  for (const rc of raw) {
    const text = rc.text.trim();
    if (!text) continue;
    const unique = [...new Set(rc.chunk_ids)];
    const valid = unique.filter((id) => byId.has(id));
    invalidStripped += unique.length - valid.length;
    if (valid.length === 0) continue;
    const supportTerms = valid.flatMap((id) => contentTerms(byId.get(id)!.chunk.content));
    const support = termCoverage(contentTerms(text), supportTerms);
    valid.forEach((id) => cited.add(id));
    claims.push({ text, refs: valid.map((id) => byId.get(id)!.ref).sort((a, b) => a - b), support });
  }
  return { claims, citedChunkIds: [...cited], invalidStripped };
}
