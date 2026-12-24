import { z } from "zod";

/** Demo tenants and roles. In a real deployment these come from the session, not the request. */
export const TENANTS = {
  "coolamon-ridge": "Coolamon Ridge Electrical",
  "nusantara-digital": "PT Nusantara Digital",
  "klinik-sehat-prima": "Klinik Sehat Prima",
} as const;
export const ROLES = ["staff", "hr_manager"] as const;

export type TenantId = keyof typeof TENANTS;
export type Role = (typeof ROLES)[number];

export const MAX_QUESTION_CHARS = 500;

export const tenantSchema = z.enum(Object.keys(TENANTS) as [TenantId, ...TenantId[]]);
export const roleSchema = z.enum(ROLES);

export const chatRequestSchema = z
  .object({
    tenant: tenantSchema,
    role: roleSchema,
    question: z.string().trim().min(2).max(MAX_QUESTION_CHARS),
    lang: z.enum(["en", "id"]).default("en"),
    turnstileToken: z.string().max(4096).optional(),
  })
  .strict();

export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** Exact predicate used by the retriever, shown in the UI as proof. */
export const SQL_ACCESS_PREDICATE = "WHERE c.tenant_id = $1 AND $2 = ANY(c.allowed_roles)";
