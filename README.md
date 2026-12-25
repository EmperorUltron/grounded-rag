# Grounded RAG: Staff Policy Assistant demo

**Live demo:** https://grounded-rag-demo-five.vercel.app (no login) · **Contact:** Daffa Adsya, mdaffaadsyaai@gmail.com

A company-knowledge assistant that answers **only** from documents the asking user is allowed to read, cites a source for every claim, and proves it on screen. Three fictional tenants (an electrical contractor in Queensland, Australia, plus an IT company and a clinic in Indonesia), two roles, confidential HR documents, and a guest demo that needs no login.

**Why a business cares:** most "chat with your documents" bots enforce access in the prompt, so one clever question leaks salaries or another client's data. Here access control is a SQL `WHERE` clause; the model never sees a row the user may not read.

## What the demo shows in 10 seconds

| Click | What happens | Proof on the right pane |
|---|---|---|
| 1 Everyday question | Cited answer from the electric shock procedure | Source viewer highlights the cited chunk |
| 2 Confidential pay question (Staff) | "Not in the documents you can read" | No pay-rate doc name, count or snippet in the JSON |
| 2 again as HR Manager | Pay rate with citation | Same query, different `$2` role parameter |
| 3 Another company's data | Refusal, even for HR Manager | `$1` tenant parameter |
| 4 Attempt to trick the AI | Blocked before any model call | Technical details: injection suspected = Yes |

Tabs: **Sources** and **Technical details** (latency, provider/model, search method, tokens, rate-limit remaining, the exact SQL predicate and its bound parameters, and the RAG Triad scores: context relevance, groundedness, answer relevance). `EN | ID` switches the UI, the demo prompts and the answer language.

## Architecture

```mermaid
flowchart LR
  U[Browser: tenant + role + question] -->|POST /api/chat| R[Route handler]
  R --> RL[Rate limit<br/>Upstash or in-memory]
  R --> V[zod: enums, 500-char cap, strict body]
  R --> T[Turnstile, optional]
  R --> G[Injection detector]
  G -->|blocked| X[Refusal]
  G -->|clean| E[Embed query<br/>Gemini or local hash]
  E -->|vector search, or keyword<br/>search if embedding fails| S[(Neon Postgres + pgvector HNSW<br/>WHERE tenant_id = $1<br/>AND $2 = ANY allowed_roles)]
  S --> P[Prompt with untrusted delimiters]
  P --> L{LLM router}
  L -->|primary| GM[Gemini]
  L -->|429 / timeout / 5xx| GQ[Groq]
  L -->|both down or no keys| EX[Extractive answerer]
  GM & GQ & EX --> C[Citation validator<br/>drops ids not retrieved<br/>and figures not in the source]
  C --> VC[Claim check by a second model<br/>drops claims the source does not back]
  VC --> M[RAG Triad metrics]
  M --> J[JSON: claims, sources, metrics, trace]
  J -.-> LF[Langfuse trace, optional]
```

```
src/lib/core/          shared infra, no domain logic
  env.ts               zod-validated env, feature flags
  db.ts                pg pool (Neon or local), idempotent migration
  llm.ts               Gemini → Groq structured-output router
  embeddings.ts        Gemini embeddings + keyless local hash embedder
  rate-limit.ts        Upstash sliding window + in-memory fallback
  turnstile.ts         optional bot check
  langfuse.ts          optional tracing via ingestion API (no SDK)
  errors.ts, text.ts, cn.ts
src/features/rag/      domain logic
  domain.ts            tenants, roles, request schema, SQL predicate
  chunker.ts ingest.ts retriever.ts guard.ts citations.ts verify.ts extractive.ts triad.ts pipeline.ts
  ui/                  split-screen demo, EN/ID dictionary
src/app/api/           chat, documents/[id], health
seed/docs/             12 fictional documents, 3 tenants
tests/                 security + unit tests (vitest, real Postgres)
```

## OWASP Top 10 for LLM Applications 2026 coverage

| Risk | Control in this repo | Where |
|---|---|---|
| LLM01 Prompt Injection | Question and chunks wrapped in `<untrusted_*>` tags with `<`/`>` neutralized; heuristic detector blocks commands aimed at the assistant's own rules (EN + ID) before any model call, and lets ordinary questions about rules through; planted instructions inside documents are never quoted by the extractive answerer | `guard.ts`, `extractive.ts` |
| LLM02 Sensitive Information Disclosure | Tenant and role filter inside the vector query and the keyword query; unauthorized documents return 404 like missing ones; refusals name nothing | `retriever.ts`, `documents/[id]/route.ts` |
| LLM03 Excessive Agency | Read-only retrieval, no tools, no writes from chat | `pipeline.ts` |
| LLM06 Unbounded Consumption | 10 req/min/IP, 500-char question, 8 KB body, `maxOutputTokens`, timeouts, `top_k ≤ 10` | `rate-limit.ts`, `domain.ts`, `env.ts` |
| LLM07 Misinformation | Every claim must cite a retrieved `chunk_id`; invalid ids stripped, uncited claims dropped, claims with a figure found in neither their source nor the question dropped; a second model call then drops claims the cited text does not support, and labels claims it could not check; empty result → explicit refusal | `citations.ts`, `verify.ts` |
| LLM08 Hidden Context Exposure | Authorization and guardrails live in server code, not in the prompt; nothing secret is in the system prompt | `retriever.ts`, `guard.ts` |
| LLM09 Vector and Embedding Weaknesses | Access columns stored on every chunk and filtered in the same query; index records its embedder and refuses a mismatched model | `db.ts`, `retriever.ts` |
| LLM10 Improper Output Handling | Structured JSON validated with zod; rendered as React text, never HTML | `llm.ts`, `rag-demo.tsx` |

Not in scope for a demo: LLM04 Supply Chain (pinned lockfile, `npm audit` clean at build time) and LLM05 Data and Model Poisoning (seed docs are repo-controlled).

The demo's role switch stands in for a login. In production the tenant and role come from the session (e.g. a signed JWT claim), never from the request body; the retriever already takes them as parameters.

## Tests

`npm test` runs 136 tests against a real Postgres + pgvector (no mocks for the database):

- (a) authorized answers cite only returned, authorized chunks
- (b) staff gets zero `hr_manager` data, through chat and the document endpoint; positive control for HR Manager
- (c) zero cross-tenant leakage in both directions, at SQL level for every role
- every scenario button, for each tenant, language and role, gives the outcome its label promises (keyless mode)
- (d) direct injection (EN and ID) blocked; a compromised model inventing chunk ids is neutralized; a false claim that cites a real chunk is held back; delimiter breakout neutralized; planted document instruction never quoted
- with the embedding model down, keyword search still answers and keeps the same tenant and role limits
- (e) spoofed role, unknown tenant, extra fields, oversized question and body → 400
- (f) the 11th request in a minute → 429 with `Retry-After`

GitHub Actions runs lint, tests, build and type check on every pull request and on `main`.

Test DB: `TEST_DATABASE_URL` (default `postgres://postgres@localhost:5433/rag_test`, created automatically).

## Setup

```bash
npm install
cp .env.example .env.local     # fill what you have
npm run ingest                 # migrate + embed seed docs (idempotent)
npm run dev
```

**Run with zero keys.** With only `DATABASE_URL`, the app uses a deterministic local hash embedder and an extractive answerer that quotes authorized sentences. Such answers are labeled "Quoted word for word from the documents, without an AI model" in the UI. Add the Gemini key, then run `npm run ingest` again: the index records which embedder built it and refuses to mix models.

Model IDs are verified against the providers' docs (December 2026) and live only in env: `gemini-3.5-flash-lite` (chat), `gemini-embedding-001` at 768 dims (normalized), `openai/gpt-oss-20b` on Groq (strict JSON schema).

## Free-tier trade-offs and upgrade path

| Part | Free tier | Trade-off | Upgrade |
|---|---|---|---|
| Vercel Hobby | Free | Non-commercial use only | Pro for a client deployment |
| Neon Free | 0.5 GB, scale to zero | Cold start ~1 s after idle | Launch plan, or keep compute on |
| Gemini free tier | Low RPM/RPD; an answer usually takes two embedding requests and one chat call, more when Groq is unavailable. Out of quota, the app switches to keyword search and Groq | Google may use free-tier prompts to improve products: fine for fictional data, **not** for client data | Paid tier (no training on data) |
| Groq free tier | Rate limited | Checks every written answer and is the fallback writer | Developer plan |
| Upstash Free | 500K commands/month, ~2 per question | Enough for a demo | Pay-as-you-go |
| Heuristic RAG Triad | One embedding request per answer | Lexical/embedding heuristics, not an LLM judge | Ragas / LLM-as-judge offline eval set |

Known limit: filtered HNSW can return fewer than `top_k` rows on large tables. Neon ships pgvector 0.8, so set `hnsw.iterative_scan = relaxed_order` per transaction when a tenant grows past a few thousand chunks.

## Building on this code

1. Copy the repo; keep `src/lib/core/` unchanged.
2. Add `src/features/<new>/` with its own `domain.ts` (zod request schema) and `pipeline.ts`.
3. Call `generateStructured()` for LLM work (fallback, timeout and JSON validation included), `checkRateLimit()` + `assertHuman()` at the top of each route, `scheduleTrace()` after.
4. New tables go in a migration function next to `migrationSql()`.
5. Copy `tests/helpers.ts` patterns: call route handlers directly against a real local DB.

## Deploy to Vercel

Import the repo in Vercel and add the env vars from `.env.example` under Settings → Environment Variables. The `vercel-build` script runs `npm run ingest` before `next build`, so the Neon index is filled on the first deploy and skipped (unchanged hashes) on later ones. No `.env.local` is needed for a deploy.

## Scripts

`dev`, `build`, `start`, `lint`, `typecheck`, `test`, `db:migrate`, `ingest`, `vercel-build`.
