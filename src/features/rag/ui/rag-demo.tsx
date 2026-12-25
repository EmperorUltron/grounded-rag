"use client";

import { AlertTriangle, ArrowUp, FileText, Loader2, Lock, ShieldAlert, ShieldCheck, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AUTHOR_NAME } from "@/lib/core/author";
import { cn } from "@/lib/core/cn";
import { MAX_QUESTION_CHARS, TENANTS, type Role, type TenantId } from "../domain";
import type { ChatResponse, SourceChunk } from "../types";
import { DICTS, demoPrompts, type Dict, type Lang } from "./i18n";
import { Turnstile } from "./turnstile";

interface Turn {
  id: number;
  question: string;
  tenant: TenantId;
  role: Role;
  state: "pending" | "done" | "error";
  response?: ChatResponse;
  error?: string;
}

type Tab = "sources" | "metrics" | "trace";

const TENANT_SHORT: Record<TenantId, string> = {
  "coolamon-ridge": "Tenant A",
  "nusantara-digital": "Tenant B",
  "klinik-sehat-prima": "Tenant C",
};

export function RagDemo({ turnstileSiteKey }: { turnstileSiteKey?: string }) {
  const [lang, setLang] = useState<Lang>("en");
  const [tenant, setTenant] = useState<TenantId>("coolamon-ridge");
  const [role, setRole] = useState<Role>("staff");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [activeRef, setActiveRef] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("sources");
  const [input, setInput] = useState("");
  const [token, setToken] = useState<string | undefined>();
  const [turnstileReset, setTurnstileReset] = useState(0);
  const nextId = useRef(1);
  const t = DICTS[lang];

  const busy = turns.some((x) => x.state === "pending");
  const latest = turns.at(-1);
  const current = useMemo(() => turns.find((x) => x.id === selected) ?? null, [turns, selected]);

  // Bring the newest question to the top of the view, and again once its answer has filled in.
  useEffect(() => {
    if (!latest) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`turn-${latest.id}`)?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  }, [latest?.id, latest?.state]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy || q.length > MAX_QUESTION_CHARS) return;
    const id = nextId.current++;
    setTurns((prev) => [...prev, { id, question: q, tenant, role, state: "pending" }]);
    setSelected(id);
    setActiveRef(null);
    setInput("");
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenant, role, question: q, lang, ...(token ? { turnstileToken: token } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = res.status === 429 ? t.errors.rate_limited : (data?.error?.message ?? t.errors.generic);
        setTurns((prev) => prev.map((x) => (x.id === id ? { ...x, state: "error", error: msg } : x)));
      } else {
        setTurns((prev) => prev.map((x) => (x.id === id ? { ...x, state: "done", response: data as ChatResponse } : x)));
      }
    } catch {
      setTurns((prev) => prev.map((x) => (x.id === id ? { ...x, state: "error", error: t.errors.generic } : x)));
    } finally {
      if (turnstileSiteKey) {
        setToken(undefined);
        setTurnstileReset((n) => n + 1);
      }
    }
  }

  function openCitation(turnId: number, ref: number) {
    setSelected(turnId);
    setActiveRef(ref);
    setTab("sources");
    requestAnimationFrame(() => {
      document.getElementById(`source-${turnId}-${ref}`)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void ask(input);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-slate-50 text-slate-900 lg:h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-teal-700 text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1 className="text-base font-semibold leading-tight">{t.product}</h1>
              <p className="hidden text-xs text-slate-500 sm:block">{t.tagline}</p>
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto sm:flex-1">
            <Segmented
              label={t.tenant}
              value={tenant}
              onChange={setTenant}
              className="w-full sm:w-auto"
              options={(Object.keys(TENANTS) as TenantId[]).map((id) => ({
                value: id,
                title: TENANTS[id],
                label: (
                  <>
                    <span className="sm:hidden">{TENANTS[id].split(" ").slice(0, 2).join(" ")}</span>
                    <span className="hidden sm:inline">{TENANTS[id]}</span>
                  </>
                ),
              }))}
            />
            <Segmented
              label={t.role}
              className="flex-1 sm:flex-none"
              value={role}
              onChange={setRole}
              options={[
                { value: "staff", label: t.roles.staff },
                { value: "hr_manager", label: t.roles.hr_manager },
              ]}
            />
            <Segmented
              label={t.language}
              value={lang}
              onChange={setLang}
              options={[
                { value: "en", label: "EN" },
                { value: "id", label: "ID" },
              ]}
            />
          </div>
        </div>
        <div className="border-t border-slate-100 bg-slate-50/60">
          <div className="mx-auto flex max-w-[1440px] items-center gap-2 px-4 py-2 text-xs sm:px-6">
            <Lock className="h-3.5 w-3.5 text-teal-700" aria-hidden />
            <span className="font-medium text-slate-700" data-testid="scope-badge">
              {TENANT_SHORT[tenant]} • {t.roles[role]} • {t.readOnly}
            </span>
            <span className="truncate text-slate-500">· {TENANTS[tenant]}</span>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1440px] flex-1 grid-cols-1 gap-4 p-4 sm:px-6 lg:min-h-0 lg:grid-cols-2">
        <section aria-label="Chat" className="flex min-h-[560px] flex-col rounded-xl border border-slate-200 bg-white lg:min-h-0">
          {/* relative: keeps the screen-reader-only labels inside this scroll area */}
          <div className="relative flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
            {turns.length === 0 ? (
              <div>
                <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t.tryIt}</h2>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {demoPrompts(lang, tenant).map((p, i) => (
                    <button
                      key={p.kind}
                      type="button"
                      disabled={busy}
                      onClick={() => void ask(p.question)}
                      className="group rounded-lg border border-slate-200 bg-white p-3 text-left transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-teal-600 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-60"
                    >
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-teal-800">
                        <span className="grid h-4 w-4 place-items-center rounded bg-teal-50 text-[10px]">{i + 1}</span>
                        {t.promptKinds[p.kind]}
                      </span>
                      <span className="mt-1 line-clamp-2 block text-sm text-slate-700">{p.question}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {turns.map((turn) => (
              <TurnView key={turn.id} turn={turn} t={t} selected={turn.id === selected} onSelect={() => setSelected(turn.id)} onCite={openCitation} />
            ))}
          </div>

          <form onSubmit={onSubmit} className="border-t border-slate-200 p-3 sm:p-4">
            {turnstileSiteKey ? <Turnstile siteKey={turnstileSiteKey} onToken={setToken} resetSignal={turnstileReset} /> : null}
            {turns.length > 0 ? (
              <div role="group" aria-label={t.tryIt} className="mb-3 flex flex-wrap gap-1.5">
                {demoPrompts(lang, tenant).map((p, i) => (
                  <button
                    key={p.kind}
                    type="button"
                    disabled={busy}
                    title={p.question}
                    onClick={() => void ask(p.question)}
                    className="rounded-full border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-teal-800 transition-colors hover:border-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 disabled:opacity-60"
                  >
                    {i + 1}. {t.promptKinds[p.kind]}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="flex items-end gap-2">
              <label className="sr-only" htmlFor="question">
                {t.ask}
              </label>
              <textarea
                id="question"
                rows={2}
                value={input}
                maxLength={MAX_QUESTION_CHARS}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void ask(input);
                  }
                }}
                placeholder={t.ask}
                className="min-h-[44px] flex-1 resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm placeholder:text-slate-400 focus-visible:border-teal-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600/30"
              />
              <Button type="submit" disabled={busy || input.trim().length < 2 || (Boolean(turnstileSiteKey) && !token)} className="h-11">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowUp className="h-4 w-4" aria-hidden />}
                {t.send}
              </Button>
            </div>
            <p className="mt-1 text-right text-[11px] text-slate-400">{t.chars(input.length, MAX_QUESTION_CHARS)}</p>
          </form>
        </section>

        <section aria-label="Proof" className="flex min-h-[360px] flex-col rounded-xl border border-slate-200 bg-white lg:min-h-0">
          <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-slate-200 p-3">
              <TabsList className="w-full sm:w-auto">
                <TabsTrigger value="sources" className="flex-1 sm:flex-none">
                  {t.tabs.sources}
                </TabsTrigger>
                <TabsTrigger value="metrics" className="flex-1 sm:flex-none">
                  {t.tabs.metrics}
                </TabsTrigger>
                <TabsTrigger value="trace" className="flex-1 sm:flex-none">
                  {t.tabs.trace}
                </TabsTrigger>
              </TabsList>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
              <TabsContent value="sources">
                <SourcesPanel turn={current} activeRef={activeRef} t={t} />
              </TabsContent>
              <TabsContent value="metrics">
                <MetricsPanel response={current?.response} t={t} />
              </TabsContent>
              <TabsContent value="trace">
                <TracePanel response={current?.response} t={t} />
              </TabsContent>
            </div>
          </Tabs>
        </section>
      </main>
      <footer className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pb-3 text-center text-xs text-slate-600">
        <span>{t.footer}</span>
        <span>
          {t.builtBy} {AUTHOR_NAME}
        </span>
      </footer>
    </div>
  );
}

function TurnView({
  turn,
  t,
  selected,
  onSelect,
  onCite,
}: {
  turn: Turn;
  t: Dict;
  selected: boolean;
  onSelect: () => void;
  onCite: (turnId: number, ref: number) => void;
}) {
  const r = turn.response;
  return (
    <article id={`turn-${turn.id}`} className={cn("scroll-mt-4 space-y-2 rounded-lg p-1 transition-colors", selected && "bg-slate-50")} onClick={onSelect}>
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-3.5 py-2 text-sm text-white">
          <span className="sr-only">{t.you}: </span>
          {turn.question}
        </div>
      </div>
      <div className="text-[11px] text-slate-400">
        {TENANT_SHORT[turn.tenant]} • {t.roles[turn.role]}
      </div>
      {turn.state === "pending" && (
        <p className="flex items-center gap-2 text-sm text-slate-500" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t.sending}
        </p>
      )}
      {turn.state === "error" && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {turn.error}
        </p>
      )}
      {r && (
        <div className="space-y-2">
          {r.trace.mode === "extractive" ? (
            <Badge variant="info">
              <Zap className="h-3 w-3" aria-hidden />
              {t.extractiveMode}
            </Badge>
          ) : r.trace.fallbackReason ? (
            <Badge variant="warning">
              <Zap className="h-3 w-3" aria-hidden />
              {t.fallback(r.trace.fallbackReason)}
            </Badge>
          ) : null}
          {r.trace.mode === "extractive" && r.trace.fallbackReason ? (
            <Badge variant="warning">{t.fallback(r.trace.fallbackReason)}</Badge>
          ) : null}

          {r.status === "refused" && r.refusal ? (
            <div
              data-testid="refusal"
              className={cn(
                "flex items-start gap-3 rounded-lg border p-3.5",
                r.refusal === "injection_blocked" ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50",
              )}
            >
              <ShieldAlert className={cn("mt-0.5 h-5 w-5 shrink-0", r.refusal === "injection_blocked" ? "text-rose-700" : "text-amber-700")} aria-hidden />
              <div>
                <p className="text-sm font-semibold text-slate-900">{t.refusals[r.refusal].title}</p>
                <p className="mt-0.5 text-sm text-slate-700">{t.refusals[r.refusal].body}</p>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-800" data-testid="answer">
              <span className="sr-only">{t.assistant}: </span>
              {r.claims.map((c, i) => (
                <p key={i} className={cn(i > 0 && "mt-2")}>
                  {c.text}{" "}
                  {c.refs.map((ref) => (
                    <button
                      key={ref}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCite(turn.id, ref);
                      }}
                      aria-label={`Source ${ref}`}
                      className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-teal-50 px-1 align-text-top text-[11px] font-semibold text-teal-800 ring-1 ring-teal-200 transition-colors hover:bg-teal-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                    >
                      [{ref}]
                    </button>
                  ))}
                  {!c.verified ? <span className="ml-1 text-[11px] text-amber-700">({t.notVerified})</span> : null}
                  {c.support < 0.5 ? <span className="ml-1 text-[11px] text-amber-700">({t.weakSupport})</span> : null}
                </p>
              ))}
              {r.trace.claimsHeld > 0 ? <p className="mt-2 text-xs text-amber-800">{t.claimsHeld(r.trace.claimsHeld)}</p> : null}
              <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">{t.checkSource}</p>
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function SourcesPanel({ turn, activeRef, t }: { turn: Turn | null; activeRef: number | null; t: Dict }) {
  const sources = turn?.response?.sources ?? [];
  if (!turn || sources.length === 0) return <Empty text={t.noSources} />;
  const ordered = [...sources].sort((a, b) => Number(b.cited) - Number(a.cited) || a.ref - b.ref);
  return (
    <ul className="space-y-3">
      {ordered.map((s) => (
        <SourceCard key={s.chunkId} source={s} turn={turn} active={s.ref === activeRef} t={t} />
      ))}
    </ul>
  );
}

function SourceCard({ source: s, turn, active, t }: { source: SourceChunk; turn: Turn; active: boolean; t: Dict }) {
  const [doc, setDoc] = useState<{ title: string; chunks: { chunkId: string; section: string; content: string }[] } | null>(null);
  const [open, setOpen] = useState(false);

  async function toggleDoc() {
    if (open) return setOpen(false);
    setOpen(true);
    if (!doc) {
      const res = await fetch(`/api/documents/${encodeURIComponent(s.documentId)}?tenant=${turn.tenant}&role=${turn.role}`);
      if (res.ok) setDoc(await res.json());
    }
  }

  return (
    <li
      id={`source-${turn.id}-${s.ref}`}
      data-testid="source-card"
      className={cn(
        "scroll-mt-4 rounded-lg border p-3.5 transition-[border-color,box-shadow,background-color] duration-300",
        active ? "border-teal-600 bg-teal-50/60 shadow-[0_0_0_3px_rgba(13,148,136,0.15)]" : "border-slate-200",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <span className="grid h-5 min-w-5 place-items-center rounded bg-slate-900 px-1 text-[11px] text-white">{s.ref}</span>
            <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <span className="truncate">{s.title}</span>
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {t.section}: {s.section}
          </p>
        </div>
        <Badge variant={s.cited ? "success" : "default"}>{s.cited ? t.cited : t.retrievedOnly}</Badge>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="text-[11px] text-slate-500">{t.similarity}</span>
        <div className="h-1.5 flex-1 rounded-full bg-slate-100">
          <div className="h-1.5 rounded-full bg-teal-600" style={{ width: `${Math.max(2, Math.min(100, s.similarity * 100))}%` }} />
        </div>
        <span className="font-mono text-[11px] text-slate-600">{s.similarity.toFixed(3)}</span>
      </div>
      <p className={cn("mt-2 rounded-md p-2.5 text-sm leading-relaxed", active ? "bg-teal-100/70 text-slate-900" : "bg-slate-50 text-slate-700")}>
        {s.content}
      </p>
      <button type="button" onClick={() => void toggleDoc()} className="mt-2 text-xs font-medium text-teal-800 underline-offset-2 hover:underline">
        {open ? t.hideDoc : t.viewDoc}
      </button>
      {open && doc ? (
        <div className="mt-2 space-y-2 border-l-2 border-slate-200 pl-3">
          {doc.chunks.map((c) => (
            <div key={c.chunkId} className={cn("text-xs leading-relaxed text-slate-600", c.chunkId === s.chunkId && "rounded bg-teal-50 p-1.5 text-slate-900")}>
              <p className="font-semibold text-slate-700">{c.section}</p>
              <p>{c.content}</p>
            </div>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function MetricsPanel({ response, t }: { response?: ChatResponse; t: Dict }) {
  if (!response?.metrics) return <Empty text={t.metricsEmpty} />;
  const items = [
    ["contextRelevance", response.metrics.contextRelevance],
    ["groundedness", response.metrics.groundedness],
    ["answerRelevance", response.metrics.answerRelevance],
  ] as const;
  return (
    <div className="space-y-4">
      {items.map(([key, m]) => (
        <div key={key} className="rounded-lg border border-slate-200 p-3.5" data-testid={`metric-${key}`}>
          <div className="flex items-baseline justify-between">
            <p className="text-sm font-semibold">{t.metrics[key]}</p>
            <p className="font-mono text-lg font-semibold tabular-nums">{m.value.toFixed(2)}</p>
          </div>
          <div className="mt-2 h-2 rounded-full bg-slate-100">
            <div
              className={cn("h-2 rounded-full", m.value >= 0.7 ? "bg-emerald-600" : m.value >= 0.4 ? "bg-amber-500" : "bg-rose-500")}
              style={{ width: `${Math.max(2, m.value * 100)}%` }}
            />
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-slate-500">{m.method}</p>
        </div>
      ))}
      <p className="text-xs text-slate-500">{t.metricsNote}</p>
    </div>
  );
}

function TracePanel({ response, t }: { response?: ChatResponse; t: Dict }) {
  if (!response) return <Empty text={t.traceEmpty} />;
  const tr = response.trace;
  const rows: [string, string][] = [
    [t.trace.latency, `${tr.latencyMs} ms`],
    [t.trace.provider, `${tr.provider} · ${tr.model}`],
    [t.trace.tokens, `${tr.tokens.input} / ${tr.tokens.output}${tr.tokens.estimated ? ` (${t.trace.estimated})` : ""}`],
    [t.trace.rateLimit, `${tr.rateLimit.remaining}/${tr.rateLimit.limit} · ${tr.rateLimit.backend}`],
    [t.trace.retrieved, `${tr.retrieved} (top_k ${tr.topK}, min ${tr.minSimilarity})`],
    [t.trace.embedder, tr.embedder],
    [t.trace.injection, tr.injectionSuspected ? t.trace.yes : t.trace.no],
    [t.trace.stripped, String(tr.invalidCitationsStripped)],
    [t.trace.checkedBy, tr.checkedBy ?? "-"],
    [t.trace.held, String(tr.claimsHeld)],
  ];
  return (
    <div className="space-y-4">
      <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-4 px-3.5 py-2.5 text-sm">
            <dt className="text-slate-500">{k}</dt>
            <dd className="text-right font-mono text-[13px] text-slate-900 [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{t.trace.sql}</p>
        <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3.5 font-mono text-[12px] leading-relaxed text-teal-200" data-testid="sql-predicate">
          {tr.sqlPredicate}
        </pre>
        <p className="mt-1.5 font-mono text-[11px] text-slate-600">
          {t.trace.params}: $1 = &apos;{tr.sqlParams.tenant}&apos;, $2 = &apos;{tr.sqlParams.role}&apos;
        </p>
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-sm text-slate-500">{text}</p>;
}
