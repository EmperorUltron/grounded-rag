import path from "node:path";
import { closePool } from "@/lib/core/db";
import { ingest } from "@/features/rag/ingest";

async function main() {
  if (!process.env.DATABASE_URL) {
    console.warn("DATABASE_URL is not set: skipping ingest.");
    return;
  }
  const dir = path.resolve(process.cwd(), "seed/docs");
  const report = await ingest(dir);
  console.log(
    `Ingest done with ${report.embedder}: ${report.documents} documents, ${report.chunks} chunks ` +
      `(${report.embedded} embedded, ${report.skipped} unchanged, ${report.removed} removed).`,
  );
}

main()
  .catch((err) => {
    console.error("Ingest failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
