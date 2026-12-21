import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { migrate, query, withTransaction } from "@/lib/core/db";
import { getEmbedder, toVectorLiteral, type Embedder } from "@/lib/core/embeddings";
import { TENANTS } from "./domain";
import { chunkDocument, parseDocument, type ParsedDocument } from "./chunker";

export interface IngestReport {
  embedder: string;
  documents: number;
  embedded: number;
  skipped: number;
  removed: number;
  chunks: number;
}

export async function loadSeedDocuments(dir: string): Promise<ParsedDocument[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  return Promise.all(files.map(async (f) => parseDocument(await readFile(path.join(dir, f), "utf8"), f)));
}

/**
 * Idempotent ingest: unchanged documents (same content hash and same
 * embedder) are skipped; changed ones are replaced atomically; documents no
 * longer in the seed folder are removed. Switching the embedding model
 * re-embeds everything.
 */
export async function ingest(dir: string, embedder: Embedder = getEmbedder()): Promise<IngestReport> {
  await migrate();
  const docs = await loadSeedDocuments(dir);

  const [meta] = await query<{ value: string }>("SELECT value FROM index_meta WHERE key = 'embedder'");
  const embedderChanged = meta?.value !== embedder.id;

  for (const [id, name] of Object.entries(TENANTS)) {
    await query("INSERT INTO tenants (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name", [id, name]);
  }

  const existing = new Map(
    (await query<{ id: string; content_hash: string }>("SELECT id, content_hash FROM documents")).map((r) => [r.id, r.content_hash]),
  );

  const report: IngestReport = { embedder: embedder.id, documents: docs.length, embedded: 0, skipped: 0, removed: 0, chunks: 0 };

  for (const doc of docs) {
    const hash = createHash("sha256").update(JSON.stringify(doc)).digest("hex");
    const chunks = chunkDocument(doc);
    report.chunks += chunks.length;
    if (!embedderChanged && existing.get(doc.id) === hash) {
      report.skipped++;
      continue;
    }
    const vectors = await embedder.embed(
      chunks.map((c) => `${doc.title} | ${c.section}\n${c.content}`),
      "document",
    );
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO documents (id, tenant_id, title, allowed_roles, content_hash, updated_at)
         VALUES ($1, $2, $3, $4, $5, now())
         ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, title = EXCLUDED.title,
           allowed_roles = EXCLUDED.allowed_roles, content_hash = EXCLUDED.content_hash, updated_at = now()`,
        [doc.id, doc.tenantId, doc.title, doc.allowedRoles, hash],
      );
      await client.query("DELETE FROM chunks WHERE document_id = $1", [doc.id]);
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        await client.query(
          `INSERT INTO chunks (id, document_id, tenant_id, allowed_roles, section, ordinal, content, embedding)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector)`,
          [c.id, doc.id, doc.tenantId, doc.allowedRoles, c.section, c.ordinal, c.content, toVectorLiteral(vectors[i])],
        );
      }
    });
    report.embedded++;
  }

  const seedIds = docs.map((d) => d.id);
  const removed = await query<{ id: string }>("DELETE FROM documents WHERE NOT (id = ANY($1)) RETURNING id", [seedIds]);
  report.removed = removed.length;

  await query(
    "INSERT INTO index_meta (key, value) VALUES ('embedder', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
    [embedder.id],
  );
  return report;
}
