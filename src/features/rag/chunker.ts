import { splitSentences } from "@/lib/core/text";
import { ROLES, TENANTS, type Role, type TenantId } from "./domain";

export interface ParsedDocument {
  id: string;
  tenantId: TenantId;
  title: string;
  allowedRoles: Role[];
  body: string;
}

export interface Chunk {
  id: string;
  documentId: string;
  section: string;
  ordinal: number;
  content: string;
}

const MAX_CHUNK_CHARS = 900;

/** Parses the small front-matter block used by /seed/docs. Rejects anything ambiguous. */
export function parseDocument(raw: string, fileName: string): ParsedDocument {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`${fileName}: missing front matter`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx > 0) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  const { id, tenant, title, allowed_roles } = meta;
  if (!id || !/^[a-z0-9-]+$/.test(id)) throw new Error(`${fileName}: invalid id`);
  if (!tenant || !(tenant in TENANTS)) throw new Error(`${fileName}: unknown tenant "${tenant}"`);
  if (!title) throw new Error(`${fileName}: missing title`);
  const roles = (allowed_roles ?? "").split(",").map((r) => r.trim()).filter(Boolean);
  if (roles.length === 0 || roles.some((r) => !(ROLES as readonly string[]).includes(r))) {
    throw new Error(`${fileName}: invalid allowed_roles`);
  }
  return { id, tenantId: tenant as TenantId, title, allowedRoles: roles as Role[], body: m[2].trim() };
}

/** Section-aware chunking: split on "## " headings, then pack sentences up to MAX_CHUNK_CHARS. */
export function chunkDocument(doc: ParsedDocument): Chunk[] {
  const sections = doc.body.split(/^##\s+/m).map((s) => s.trim()).filter(Boolean);
  const chunks: Chunk[] = [];
  for (const section of sections) {
    const nl = section.indexOf("\n");
    const heading = nl === -1 ? section : section.slice(0, nl).trim();
    const text = nl === -1 ? "" : section.slice(nl + 1).trim();
    if (!text) continue;
    let current = "";
    for (const sentence of splitSentences(text)) {
      if (current && current.length + sentence.length + 1 > MAX_CHUNK_CHARS) {
        chunks.push(makeChunk(doc.id, heading, chunks.length, current));
        current = "";
      }
      current = current ? `${current} ${sentence}` : sentence;
    }
    if (current) chunks.push(makeChunk(doc.id, heading, chunks.length, current));
  }
  return chunks;
}

function makeChunk(documentId: string, section: string, ordinal: number, content: string): Chunk {
  return { id: `${documentId}#${ordinal}`, documentId, section, ordinal, content };
}
