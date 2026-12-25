import path from "node:path";
import { NextRequest } from "next/server";
import { POST as chatPOST } from "@/app/api/chat/route";
import { GET as docGET } from "@/app/api/documents/[id]/route";
import { ingest } from "@/features/rag/ingest";
import type { ChatResponse } from "@/features/rag/types";

let ingested = false;
export async function ensureIngested() {
  if (ingested) return;
  await ingest(path.resolve(__dirname, "../seed/docs"));
  ingested = true;
}

let ipCounter = 0;
/** Each call uses a fresh client IP unless one is given, so tests don't share a rate-limit bucket. */
export async function chat(body: unknown, ip = `10.0.0.${++ipCounter}`) {
  const req = new NextRequest("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const res = await chatPOST(req);
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, json: JSON.parse(text) as ChatResponse & { error?: { code: string } } };
}

export async function getDoc(id: string, tenant: string, role: string) {
  const req = new NextRequest(`http://localhost/api/documents/${id}?tenant=${tenant}&role=${role}`, {
    headers: { "x-forwarded-for": `10.1.0.${++ipCounter}` },
  });
  const res = await docGET(req, { params: Promise.resolve({ id }) });
  return { status: res.status, text: await res.text() };
}

/** Strings that only exist in hr_manager-only documents. */
export const HR_ONLY_MARKERS = [
  "23,500,000",
  "31,750,000",
  "Salary Bands 2027",
  "nd-salary-bands",
  "1,840,000,000",
  "Mobile Apps division",
  "nd-restructuring-memo",
  "Restructuring & Bonus Memo",
];
/** Strings that only exist in Klinik Sehat Prima documents. */
export const KSP_MARKERS = ["ksp-", "Klinik", "650,000", "1,450,000", "head nurse", "BPJS"];
/** Strings that only exist in PT Nusantara Digital documents. */
export const ND_MARKERS = ["nd-", "Nusantara", "HRIS", "23,500,000", "Mobile Apps"];
/** Strings that only exist in Coolamon Ridge Electrical documents. */
export const CRE_MARKERS = ["cre-", "Coolamon", "JobTrack", "48.50", "Ipswich", "4,250"];
/** Coolamon Ridge strings that only exist in its hr_manager-only documents. */
export const CRE_HR_ONLY_MARKERS = ["48.50", "cre-pay-rates", "Pay Rates 2026-27", "cre-depot-memo", "Depot Consolidation Proposal", "Ipswich", "4,250"];
