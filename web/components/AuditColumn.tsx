"use client";

import { useEffect, useRef } from "react";
import type { AuditEntry, RunOutcome } from "../../src/shared/types";

const ACCENT_BY_ACTOR = {
  "AI Agent": "var(--color-agent)",
  "Agentic AI": "var(--color-agentic)",
} as const;

const PHASE_LABEL: Record<AuditEntry["phase"], string> = {
  ingest: "ingest",
  plan: "plan",
  investigate: "investigate",
  reflect: "reflect",
  decide: "decide",
  governance_gate: "governance gate",
  act: "act",
  verify: "verify",
  escalate: "escalate",
};

export function AuditColumn({
  actor,
  subtitle,
  entries,
  outcome,
  status,
}: {
  actor: "AI Agent" | "Agentic AI";
  subtitle: string;
  entries: AuditEntry[];
  outcome: RunOutcome | null;
  status: "idle" | "running" | "done" | "error";
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [entries.length]);

  const accent = ACCENT_BY_ACTOR[actor];
  const statusBadge =
    status === "running" ? (
      <span className="flex items-center gap-2 text-xs text-[var(--color-text-dim)]">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: accent }} />
        running
      </span>
    ) : status === "done" ? (
      <span className="text-xs text-[var(--color-text-dim)]">
        {outcome?.resolved ? "resolved" : outcome?.audit.some((e) => e.phase === "escalate") ? "escalated" : "unresolved"}
      </span>
    ) : status === "error" ? (
      <span className="text-xs text-[var(--color-danger)]">error</span>
    ) : null;

  return (
    <div className="flex h-full min-h-0 flex-col rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)]">
      <header className="shrink-0 flex items-baseline justify-between border-b border-[var(--color-border)] px-5 py-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: accent }}>
            {actor}
          </h2>
          <p className="text-xs text-[var(--color-text-dim)]">{subtitle}</p>
        </div>
        {statusBadge}
      </header>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto px-5 py-4 font-mono text-[13px] leading-relaxed"
      >
        {entries.length === 0 && status === "idle" && (
          <p className="text-[var(--color-text-dim)]">Waiting to start…</p>
        )}
        {entries.map((entry) => (
          <Entry key={`${entry.actor}-${entry.step}`} entry={entry} accent={accent} />
        ))}
      </div>

      {outcome && <OutcomeFooter outcome={outcome} />}
    </div>
  );
}

function Entry({ entry, accent }: { entry: AuditEntry; accent: string }) {
  const confidence = entry.confidence;
  const blast = entry.blast_radius;
  return (
    <div className="mb-3 border-l-2 pl-3" style={{ borderColor: accent + "55" }}>
      <div className="text-[var(--color-text-dim)] text-[11px] uppercase tracking-wider">
        step {entry.step} · {PHASE_LABEL[entry.phase]}
        {entry.tool && <> · tool=<span style={{ color: accent }}>{entry.tool}</span></>}
        {typeof confidence === "number" && (
          <> · <span className={confidenceClass(confidence)}>confidence={confidence.toFixed(2)}</span></>
        )}
        {blast && <> · <span className={blastClass(blast)}>blast={blast}</span></>}
        {entry.hitl_required && (
          <> · <span className="rounded bg-[var(--color-warning)] px-1 text-black">HITL</span></>
        )}
        {entry.hitl_outcome && (
          <> · <span className={entry.hitl_outcome === "approved" ? "text-[var(--color-success)]" : "text-[var(--color-danger)]"}>→ {entry.hitl_outcome}</span></>
        )}
      </div>
      <div className="whitespace-pre-wrap text-[var(--color-text)]">{entry.summary}</div>
      {entry.rationale && (
        <div className="mt-1 text-[var(--color-text-dim)] italic">rationale: {entry.rationale}</div>
      )}
      {entry.tool_output_summary && (
        <div className="mt-1 text-[var(--color-text-dim)]">→ {entry.tool_output_summary}</div>
      )}
    </div>
  );
}

function OutcomeFooter({ outcome }: { outcome: RunOutcome }) {
  const escalated = outcome.audit.some((e) => e.phase === "escalate");
  const stateColor = outcome.resolved
    ? "var(--color-success)"
    : escalated
      ? "var(--color-warning)"
      : "var(--color-danger)";
  const stateLabel = outcome.resolved ? "RESOLVED" : escalated ? "ESCALATED TO HUMAN" : "UNRESOLVED";
  return (
    <footer className="shrink-0 border-t border-[var(--color-border)] px-5 py-3 text-xs">
      <div className="mb-2 font-mono font-bold" style={{ color: stateColor }}>
        {stateLabel}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[var(--color-text-dim)]">
        <dt>resolution</dt>
        <dd className="truncate text-[var(--color-text)]">{outcome.resolution}</dd>
        <dt>root cause</dt>
        <dd>{outcome.rootCauseIdentified ? "identified" : "not identified"}</dd>
        <dt>steps</dt>
        <dd>{outcome.totalSteps}</dd>
        <dt>LLM calls</dt>
        <dd>{outcome.llmCalls}</dd>
        <dt>tool calls</dt>
        <dd>{outcome.toolCalls}</dd>
        <dt>HITL invocations</dt>
        <dd>{outcome.hitlInvocations}</dd>
      </dl>
    </footer>
  );
}

function confidenceClass(c: number): string {
  if (c >= 0.75) return "text-[var(--color-success)]";
  if (c >= 0.5) return "text-[var(--color-warning)]";
  return "text-[var(--color-danger)]";
}

function blastClass(b: "low" | "medium" | "high"): string {
  if (b === "high") return "text-[var(--color-danger)]";
  if (b === "medium") return "text-[var(--color-warning)]";
  return "text-[var(--color-success)]";
}
