import { query } from "@/lib/core/db";
import { toVectorLiteral, type Embedder } from "@/lib/core/embeddings";
import { AppError } from "@/lib/core/errors";
import { SQL_ACCESS_PREDICATE, type Role, type TenantId } from "./domain";

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  title: string;
  section: string;
  content: string;
  similarity: number;
}

/**
 * Access control lives here, in SQL, never in the prompt: rows outside the
 * caller's tenant or role are never read, so they cannot reach the model,
 * the response or the logs.
 */
export const RETRIEVE_SQL = `
SELECT c.id AS chunk_id, c.document_id, d.title, c.section, c.content,
       1 - (c.embedding <=> $3::vector) AS similarity
FROM chunks c
JOIN documents d ON d.id = c.document_id
${SQL_ACCESS_PREDICATE}
ORDER BY c.embedding <=> $3::vector
LIMIT $4`;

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
  const rows = await query<{
    chunk_id: string;
    document_id: string;
    title: string;
    section: string;
    content: string;
    similarity: number;
  }>(RETRIEVE_SQL, [args.tenant, args.role, toVectorLiteral(args.queryVector), args.topK]);
  return rows.map((r) => ({
    chunkId: r.chunk_id,
    documentId: r.document_id,
    title: r.title,
    section: r.section,
    content: r.content,
    similarity: Number(r.similarity),
  }));
}

export function resetIndexCheck(): void {
  indexEmbedder = undefined;
}
