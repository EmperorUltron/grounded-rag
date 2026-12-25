import { query } from "@/lib/core/db";
import { toVectorLiteral, type Embedder } from "@/lib/core/embeddings";
import { AppError } from "@/lib/core/errors";
import { contentTerms, termCoverage } from "@/lib/core/text";
import { SQL_ACCESS_PREDICATE, type Role, type TenantId } from "./domain";

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  title: string;
  section: string;
  content: string;
  similarity: number;
  /** Stored vector of the chunk, so scoring an answer does not embed it again. */
  embedding?: number[];
}

/**
 * Access control lives here, in SQL, never in the prompt: rows outside the
 * caller's tenant or role are never read, so they cannot reach the model,
 * the response or the logs.
 */
export const RETRIEVE_SQL = `
SELECT c.id AS chunk_id, c.document_id, d.title, c.section, c.content, c.embedding::text AS embedding,
       1 - (c.embedding <=> $3::vector) AS similarity
FROM chunks c
JOIN documents d ON d.id = c.document_id
${SQL_ACCESS_PREDICATE}
ORDER BY c.embedding <=> $3::vector
LIMIT $4`;

/** Backup search for when the query cannot be embedded. Same access predicate as the vector search. */
export const KEYWORD_SQL = `
SELECT c.id AS chunk_id, c.document_id, d.title, c.section, c.content
FROM chunks c
JOIN documents d ON d.id = c.document_id
CROSS JOIN LATERAL to_tsvector('english', d.title || ' ' || c.section || ' ' || c.content) AS words
${SQL_ACCESS_PREDICATE} AND words @@ to_tsquery('english', $3)
ORDER BY ts_rank(words, to_tsquery('english', $3)) DESC, c.id
LIMIT $4`;

interface ChunkRow {
  chunk_id: string;
  document_id: string;
  title: string;
  section: string;
  content: string;
}

const toChunk = (r: ChunkRow) => ({ chunkId: r.chunk_id, documentId: r.document_id, title: r.title, section: r.section, content: r.content });

let indexEmbedder: { id: string; checkedAt: number } | undefined;

async function assertIndexMatches(embedder: Embedder): Promise<void> {
  if (indexEmbedder && Date.now() - indexEmbedder.checkedAt < 60_000 && indexEmbedder.id === embedder.id) return;
  const [row] = await query<{ value: string }>("SELECT value FROM index_meta WHERE key = 'embedder'");
  if (!row) throw new AppError("index_mismatch", "The document index is empty. Run `npm run ingest`.");
  if (row.value !== embedder.id) {
    throw new AppError("index_mismatch", "The document index was built with a different embedding model. Run `npm run ingest`.");
  }
  indexEmbedder = { id: row.value, checkedAt: Date.now() };
}

export async function retrieve(args: {
  tenant: TenantId;
  role: Role;
  queryVector: number[];
  embedder: Embedder;
  topK: number;
}): Promise<RetrievedChunk[]> {
  await assertIndexMatches(args.embedder);
  const rows = await query<ChunkRow & { similarity: number; embedding: string }>(RETRIEVE_SQL, [args.tenant, args.role, toVectorLiteral(args.queryVector), args.topK]);
  return rows.map((r) => ({ ...toChunk(r), similarity: Number(r.similarity), embedding: JSON.parse(r.embedding) as number[] }));
}

/** Chunks that share at least one word with the question. `similarity` is the share of question words found. */
export async function retrieveByKeyword(args: { tenant: TenantId; role: Role; question: string; topK: number }): Promise<RetrievedChunk[]> {
  const terms = contentTerms(args.question, { translate: true });
  if (terms.length === 0) return [];
  // Unstemmed, because Postgres does its own stemming ("bonus" must not arrive as "bonu").
  // contentTerms returns only [a-z0-9] words, so joining them cannot break the tsquery syntax.
  const words = [...new Set(contentTerms(args.question, { translate: true, stem: false }))].join(" | ");
  const rows = await query<ChunkRow>(KEYWORD_SQL, [args.tenant, args.role, words, args.topK]);
  return rows.map((r) => ({ ...toChunk(r), similarity: termCoverage(terms, contentTerms(`${r.title} ${r.section} ${r.content}`)) }));
}

export function resetIndexCheck(): void {
  indexEmbedder = undefined;
}
