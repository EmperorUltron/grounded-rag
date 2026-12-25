import { contentTerms, figures, termCoverage } from "@/lib/core/text";
import type { RetrievedChunk } from "./retriever";
import type { Claim } from "./types";

export interface RawClaim {
  text: string;
  chunk_ids: string[];
}

export interface ValidationResult {
  claims: Claim[];
  invalidStripped: number;
  /** Claims dropped because they state a figure their cited chunks do not contain. */
  figuresHeld: number;
}

/**
 * Deterministic citation check (LLM07): a citation counts only if it names
 * a chunk that this request retrieved under the caller's access scope.
 * Claims left with no valid citation are dropped, never shown uncited, and
 * so are claims with a figure (price, date, phone number) missing from the
 * chunks they cite.
 */
export function validateClaims(raw: RawClaim[], retrieved: RetrievedChunk[]): ValidationResult {
  const byId = new Map(retrieved.map((c, i) => [c.chunkId, { chunk: c, ref: i + 1 }]));
  const claims: Claim[] = [];
  let invalidStripped = 0;
  let figuresHeld = 0;

  for (const rc of raw) {
    const text = rc.text.trim();
    if (!text) continue;
    const unique = [...new Set(rc.chunk_ids)];
    const valid = unique.filter((id) => byId.has(id));
    invalidStripped += unique.length - valid.length;
    if (valid.length === 0) continue;
    const sourceFigures = new Set(
      valid.flatMap((id) => {
        const { title, section, content } = byId.get(id)!.chunk;
        return figures(`${title} ${section} ${content}`);
      }),
    );
    if (figures(text).some((f) => !sourceFigures.has(f))) {
      figuresHeld++;
      continue;
    }
    const supportTerms = valid.flatMap((id) => contentTerms(byId.get(id)!.chunk.content));
    const support = termCoverage(contentTerms(text), supportTerms);
    claims.push({ text, refs: valid.map((id) => byId.get(id)!.ref).sort((a, b) => a - b), support, verified: false });
  }
  return { claims, invalidStripped, figuresHeld };
}
