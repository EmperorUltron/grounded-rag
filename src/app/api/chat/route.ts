import { NextResponse, type NextRequest } from "next/server";
import { AppError, errorResponse } from "@/lib/core/errors";
import { scheduleTrace } from "@/lib/core/langfuse";
import { checkRateLimit, clientIp } from "@/lib/core/rate-limit";
import { assertHuman } from "@/lib/core/turnstile";
import { chatRequestSchema } from "@/features/rag/domain";
import { answerQuestion } from "@/features/rag/pipeline";

export const maxDuration = 60;

const MAX_BODY_BYTES = 8 * 1024;

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req.headers);
    const rl = await checkRateLimit(`chat:${ip}`);
    const rlHeaders = {
      "X-RateLimit-Limit": String(rl.limit),
      "X-RateLimit-Remaining": String(rl.remaining),
    };
    if (!rl.success) {
      const retryAfter = Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000));
      throw new AppError("rate_limited", "Too many requests. Please wait a minute.", { ...rlHeaders, "Retry-After": String(retryAfter) });
    }

    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) throw new AppError("bad_request", "Request body too large.");
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new AppError("bad_request", "Body must be JSON.");
    }
    const parsed = chatRequestSchema.safeParse(json);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "body"))].join(", ");
      throw new AppError("bad_request", `Invalid request: ${fields}.`);
    }
    await assertHuman(parsed.data.turnstileToken, ip);

    const startedAt = new Date();
    const { response, traceInput } = await answerQuestion(parsed.data, { rateLimit: rl });

    scheduleTrace(() => ({
        name: "rag-chat",
        input: { question: parsed.data.question, tenant: parsed.data.tenant, role: parsed.data.role, ...traceInput },
        output: { status: response.status, refusal: response.refusal, claims: response.claims },
        metadata: { ...response.trace, metrics: response.metrics },
        startedAt,
        endedAt: new Date(),
        model: response.trace.model,
        usage: { input: response.trace.tokens.input, output: response.trace.tokens.output },
    }));

    return NextResponse.json(response, { headers: { ...rlHeaders, "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
