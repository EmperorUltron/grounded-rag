@AGENTS.md

# Commands

- `npm test`: needs Postgres with pgvector on `localhost:5433`, or set `TEST_DATABASE_URL`
- `npm run lint`, `npm run build`, then `npm run typecheck` (the build generates the Next.js route types)
- `npm run ingest`: loads `seed/docs` into the database in `DATABASE_URL`

# Rules

- Tenant and role access is enforced in SQL (`src/features/rag/retriever.ts`), never in the prompt.
- Companies, people and figures in `seed/docs` are fictional. Check a new company name against real businesses first.
- A new tenant needs: an entry in `TENANTS` (`domain.ts`) and `seed/docs/tenants.json`, its documents, demo prompts in both languages, and isolation tests.
- Keep email addresses, phone numbers and outside links off the demo page.
- Never print, copy or commit values from `.env.local`.
- Labels on the demo page use a business owner's words. Scores, SQL and model names belong in the "Technical details" tab.
- Record technical decisions in `docs/decisions.md`, one or two sentences each.
