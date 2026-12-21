import { closePool, migrate } from "@/lib/core/db";

migrate()
  .then(() => console.log("Migration applied."))
  .catch((err) => {
    console.error("Migration failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
