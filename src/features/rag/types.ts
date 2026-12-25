/** Shapes shared by the API and the UI. */
export interface SourceChunk {
  ref: number;
  chunkId: string;
  documentId: string;
  title: string;
  section: string;
  content: string;
  similarity: number;
  cited: boolean;
}

export interface Claim {
  text: string;
  refs: number[];
  /** Lexical support of the claim by its cited chunks (0..1). */
  support: number;
  /** A second model call confirmed that the cited chunks state this claim (quoted sentences count as confirmed). */
  verified: boolean;
}

export type RefusalReason = "no_authorized_evidence" | "injection_blocked" | "unsupported_answer";

export interface Metric {
  value: number;
  method: string;
}

export interface TriadMetrics {
  contextRelevance: Metric;
  groundedness: Metric;
  answerRelevance: Metric;
}

export interface ChatTrace {
  latencyMs: number;
  mode: "llm" | "extractive";
  provider: "gemini" | "groq" | "extractive";
  model: string;
  fallbackReason?: string;
  tokens: { input: number; output: number; estimated: boolean };
  rateLimit: { limit: number; remaining: number; backend: "upstash" | "memory" };
  sqlPredicate: string;
  sqlParams: { tenant: string; role: string };
  topK: number;
  minSimilarity: number;
  retrieved: number;
  embedder: string;
  injectionSuspected: boolean;
  invalidCitationsStripped: number;
  /** Claims not shown because their cited chunks do not back them up. */
  claimsHeld: number;
  /** Provider and model that checked the claims; unset when no check ran. */
  checkedBy?: string;
}

export interface ChatResponse {
  status: "answered" | "refused";
  refusal?: RefusalReason;
  claims: Claim[];
  sources: SourceChunk[];
  metrics: TriadMetrics | null;
  trace: ChatTrace;
}
