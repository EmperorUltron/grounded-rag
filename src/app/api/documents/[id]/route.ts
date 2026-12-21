import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/core/db";
import { AppError, errorResponse } from "@/lib/core/errors";
import { checkRateLimit, clientIp } from "@/lib/core/rate-limit";
import { roleSchema, SQL_ACCESS_PREDICATE, tenantSchema } from "@/features/rag/domain";


/**
 * Full document for the source viewer. The same tenant/role predicate as
 * retrieval; an unauthorized document answers 404 exactly like a missing
 * one, so its existence is not revealed.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const rl = await checkRateLimit(`doc:${clientIp(req.headers)}`);
    if (!rl.success) throw new AppError("rate_limited", "Too many requests. Please wait a minute.", { "Retry-After": "60" });

    const { id } = await ctx.params;
    const tenant = tenantSchema.safeParse(req.nextUrl.searchParams.get("tenant"));
    const role = roleSchema.safeParse(req.nextUrl.searchParams.get("role"));
    if (!tenant.success || !role.success || !/^[a-z0-9-]{1,80}$/.test(id)) {
      throw new AppError("bad_request", "Invalid tenant, role or document id.");
    }

    const rows = await query<{ title: string; section: string; ordinal: number; content: string; chunk_id: string }>(
      `SELECT d.title, c.section, c.ordinal, c.content, c.id AS chunk_id
       FROM chunks c JOIN documents d ON d.id = c.document_id
       ${SQL_ACCESS_PREDICATE} AND c.document_id = $3
       ORDER BY c.ordinal`,
      [tenant.data, role.data, id],
    );
    if (rows.length === 0) throw new AppError("not_found", "Document not found.");

    return NextResponse.json(
      {
        id,
        title: rows[0].title,
        chunks: rows.map((r) => ({ chunkId: r.chunk_id, section: r.section, content: r.content })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
