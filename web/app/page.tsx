"use client";

import { useCallback, useState } from "react";
import { ControlBar } from "../components/ControlBar";
import { AuditColumn } from "../components/AuditColumn";
import { ApprovalModal, type PendingApproval } from "../components/ApprovalModal";
import type { ProviderConfig } from "../../src/shared/llm";
import { SCENARIOS } from "../../src/shared/scenarios";
import type { AuditEntry, RunOutcome, ScenarioId } from "../../src/shared/types";

type ColumnStatus = "idle" | "running" | "done" | "error";

export default function Page() {
  const [scenario, setScenario] = useState<ScenarioId>("B");
  const [provider, setProvider] = useState<ProviderConfig>({ name: "anthropic" });
  const [running, setRunning] = useState(false);

  const [agentEvents, setAgentEvents] = useState<AuditEntry[]>([]);
  const [agenticEvents, setAgenticEvents] = useState<AuditEntry[]>([]);
  const [agentOutcome, setAgentOutcome] = useState<RunOutcome | null>(null);
  const [agenticOutcome, setAgenticOutcome] = useState<RunOutcome | null>(null);
  const [agentStatus, setAgentStatus] = useState<ColumnStatus>("idle");
  const [agenticStatus, setAgenticStatus] = useState<ColumnStatus>("idle");
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [providerInfo, setProviderInfo] = useState<{ name: string; model: string } | null>(null);
  const [topError, setTopError] = useState<string | null>(null);

  const onDecide = useCallback(
    async (decision: "approved" | "denied") => {
      if (!pending) return;
      const id = pending.tool_use_id;
      setPending(null);
      await fetch("/api/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tool_use_id: id, decision }),
      });
    },
    [pending],
  );

  async function run() {
    setRunning(true);
    setAgentEvents([]);
    setAgenticEvents([]);
    setAgentOutcome(null);
    setAgenticOutcome(null);
    setAgentStatus("running");
    setAgenticStatus("running");
    setPending(null);
    setProviderInfo(null);
    setTopError(null);

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenarioId: scenario, provider }),
      });
      if (!res.ok || !res.body) {
        const text = await res.text();
        setTopError(`Run failed: ${res.status} ${text}`);
        setAgentStatus("error");
        setAgenticStatus("error");
        setRunning(false);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (!block.startsWith("data: ")) continue;
          const payload = block.slice(6);
          if (!payload.trim()) continue;
          let ev;
          try {
            ev = JSON.parse(payload);
          } catch {
            continue;
          }
          handleEvent(ev);
        }
      }
    } catch (err) {
      setTopError(err instanceof Error ? err.message : String(err));
      setAgentStatus("error");
      setAgenticStatus("error");
    } finally {
      setRunning(false);
    }
  }

  function handleEvent(ev: { kind: string; [k: string]: unknown }) {
    switch (ev.kind) {
      case "provider":
        setProviderInfo({
          name: String(ev.name),
          model: String(ev.model),
        });
        break;
      case "audit": {
        const entry = ev.entry as AuditEntry;
        if (ev.actor === "AI Agent") setAgentEvents((p) => [...p, entry]);
        else setAgenticEvents((p) => [...p, entry]);
        break;
      }
      case "approval-needed":
        setPending({
          tool_use_id: String(ev.tool_use_id),
          proposed_action: String(ev.proposed_action),
          rationale: String(ev.rationale),
          blast_radius: ev.blast_radius as PendingApproval["blast_radius"],
          confidence: Number(ev.confidence),
        });
        break;
      case "outcome": {
        const o = ev.outcome as RunOutcome;
        if (ev.actor === "AI Agent") {
          setAgentOutcome(o);
          setAgentStatus("done");
        } else {
          setAgenticOutcome(o);
          setAgenticStatus("done");
        }
        break;
      }
      case "error":
        if (ev.actor === "AI Agent") setAgentStatus("error");
        else if (ev.actor === "Agentic AI") setAgenticStatus("error");
        else setTopError(String(ev.message));
        break;
    }
  }

  const incident = SCENARIOS[scenario];

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="shrink-0 border-b border-[var(--color-border)] bg-[var(--color-panel)]">
        <div className="mx-auto max-w-7xl px-6 py-4">
          <h1 className="text-xl font-semibold">AI Agents vs Agentic AI</h1>
          <p className="text-sm text-[var(--color-text-dim)]">
            Two architectures · same incident · live side-by-side
          </p>
        </div>
      </header>

      <div className="shrink-0">
        <ControlBar
          scenario={scenario}
          setScenario={setScenario}
          provider={provider}
          setProvider={setProvider}
          onRun={run}
          running={running}
          providerInfo={providerInfo}
        />
      </div>

      <div className="shrink-0 border-b border-[var(--color-border)] bg-[var(--color-bg)]">
        <div className="mx-auto max-w-7xl px-6 py-3">
          <div className="text-xs text-[var(--color-text-dim)]">
            <span className="font-semibold uppercase tracking-wider">Incident: </span>
            {incident.alertSummary}
          </div>
          <div className="mt-1 text-xs text-[var(--color-text-dim)]">
            <span className="font-semibold uppercase tracking-wider">Ground truth: </span>
            {incident.groundTruthRootCause}
          </div>
        </div>
      </div>

      {topError && (
        <div className="shrink-0 border-b border-[var(--color-danger)] bg-[var(--color-danger)]/10 px-6 py-2 text-sm text-[var(--color-danger)]">
          {topError}
        </div>
      )}

      <main className="mx-auto grid w-full max-w-7xl min-h-0 flex-1 grid-cols-1 gap-4 px-6 py-4 lg:grid-cols-2">
        <AuditColumn
          actor="AI Agent"
          subtitle="bounded runbook · 5 tools · single action"
          entries={agentEvents}
          outcome={agentOutcome}
          status={agentStatus}
        />
        <AuditColumn
          actor="Agentic AI"
          subtitle="goal-driven · 10 tools · plan → reflect → gate → act → verify"
          entries={agenticEvents}
          outcome={agenticOutcome}
          status={agenticStatus}
        />
      </main>

      <footer className="shrink-0 border-t border-[var(--color-border)] bg-[var(--color-panel)] px-6 py-3 text-center text-xs text-[var(--color-text-dim)]">
        Mocked infrastructure · no real systems touched · BYOK
      </footer>

      {pending && <ApprovalModal pending={pending} onDecide={onDecide} />}
    </div>
  );
}
