"use client";

import { useEffect } from "react";

export interface PendingApproval {
  tool_use_id: string;
  proposed_action: string;
  rationale: string;
  blast_radius: "low" | "medium" | "high";
  confidence: number;
}

export function ApprovalModal({
  pending,
  onDecide,
}: {
  pending: PendingApproval;
  onDecide: (decision: "approved" | "denied") => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Enter") onDecide("approved");
      if (e.key === "Escape") onDecide("denied");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDecide]);

  const blastColor =
    pending.blast_radius === "high"
      ? "text-[var(--color-danger)]"
      : pending.blast_radius === "medium"
        ? "text-[var(--color-warning)]"
        : "text-[var(--color-success)]";

  const confColor =
    pending.confidence >= 0.75
      ? "text-[var(--color-success)]"
      : pending.confidence >= 0.5
        ? "text-[var(--color-warning)]"
        : "text-[var(--color-danger)]";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] p-8 shadow-2xl">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--color-warning)]">
          Governance Gate · Human Approval Required
        </div>
        <h2 className="mb-6 text-2xl font-semibold">
          Approve action from Agentic AI?
        </h2>

        <dl className="mb-6 space-y-3 text-sm">
          <div className="grid grid-cols-[140px_1fr] gap-3">
            <dt className="text-[var(--color-text-dim)]">Proposed action</dt>
            <dd className="font-mono text-[var(--color-agentic)]">
              {pending.proposed_action}
            </dd>
          </div>
          <div className="grid grid-cols-[140px_1fr] gap-3">
            <dt className="text-[var(--color-text-dim)]">Blast radius</dt>
            <dd className={`font-mono uppercase ${blastColor}`}>
              {pending.blast_radius}
            </dd>
          </div>
          <div className="grid grid-cols-[140px_1fr] gap-3">
            <dt className="text-[var(--color-text-dim)]">Confidence</dt>
            <dd className={`font-mono ${confColor}`}>
              {pending.confidence.toFixed(2)}
            </dd>
          </div>
          <div className="grid grid-cols-[140px_1fr] gap-3">
            <dt className="text-[var(--color-text-dim)]">Rationale</dt>
            <dd className="text-[var(--color-text)] leading-relaxed">
              {pending.rationale}
            </dd>
          </div>
        </dl>

        <div className="flex gap-3">
          <button
            onClick={() => onDecide("approved")}
            className="flex-1 rounded-md bg-[var(--color-success)] px-6 py-3 text-base font-semibold text-black transition hover:brightness-110"
          >
            Approve
            <span className="ml-2 text-xs opacity-60">⏎</span>
          </button>
          <button
            onClick={() => onDecide("denied")}
            className="flex-1 rounded-md border border-[var(--color-border)] bg-transparent px-6 py-3 text-base font-semibold text-[var(--color-text)] transition hover:bg-white/5"
          >
            Deny
            <span className="ml-2 text-xs opacity-60">esc</span>
          </button>
        </div>

        <p className="mt-4 text-xs text-[var(--color-text-dim)]">
          The Agentic system has paused execution and is awaiting your decision.
          This gate fires whenever the proposed action has blast radius ≥ medium
          or confidence &lt; 0.75.
        </p>
      </div>
    </div>
  );
}
