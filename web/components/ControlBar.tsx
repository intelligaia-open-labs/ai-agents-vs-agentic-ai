"use client";

import type { ProviderConfig } from "../../src/shared/llm";
import type { ScenarioId } from "../../src/shared/types";
import { SCENARIOS } from "../../src/shared/scenarios";

export function ControlBar({
  scenario,
  setScenario,
  provider,
  setProvider,
  onRun,
  running,
  providerInfo,
}: {
  scenario: ScenarioId;
  setScenario: (s: ScenarioId) => void;
  provider: ProviderConfig;
  setProvider: (p: ProviderConfig) => void;
  onRun: () => void;
  running: boolean;
  providerInfo: { name: string; model: string } | null;
}) {
  return (
    <div className="border-b border-[var(--color-border)] bg-[var(--color-panel)]">
      <div className="mx-auto max-w-7xl px-6 py-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="space-y-3">
            <ScenarioRow scenario={scenario} setScenario={setScenario} />
            <ProviderRow provider={provider} setProvider={setProvider} />
          </div>
          <div className="flex flex-col items-end gap-2">
            {providerInfo && (
              <div className="font-mono text-xs text-[var(--color-text-dim)]">
                connected: {providerInfo.name} · {providerInfo.model}
              </div>
            )}
            <button
              onClick={onRun}
              disabled={running}
              className="rounded-md bg-white px-6 py-2 text-sm font-semibold text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {running ? "Running…" : "Run side-by-side"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ScenarioRow({
  scenario,
  setScenario,
}: {
  scenario: ScenarioId;
  setScenario: (s: ScenarioId) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-dim)]">
        Scenario
      </div>
      <div className="flex flex-wrap gap-2">
        {(["A", "B", "C"] as const).map((id) => {
          const s = SCENARIOS[id];
          const active = scenario === id;
          return (
            <button
              key={id}
              onClick={() => setScenario(id)}
              className={`flex-1 min-w-[200px] rounded border px-3 py-2 text-left text-xs transition ${
                active
                  ? "border-white bg-white/5"
                  : "border-[var(--color-border)] hover:border-white/30"
              }`}
            >
              <div className="font-semibold">
                {id} · {s.title}
              </div>
              <div className="mt-1 text-[var(--color-text-dim)]">
                {s.alertSummary.replace(/^PagerDuty:\s*/, "")}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ProviderRow({
  provider,
  setProvider,
}: {
  provider: ProviderConfig;
  setProvider: (p: ProviderConfig) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-dim)]">
        Provider (bring your own key — used per-request, never stored)
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_1fr_180px_240px]">
        <select
          value={provider.name}
          onChange={(e) =>
            setProvider({ ...provider, name: e.target.value as ProviderConfig["name"] })
          }
          className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 text-xs"
        >
          <option value="anthropic">anthropic</option>
          <option value="openai">openai</option>
          <option value="ollama">ollama</option>
        </select>
        <input
          type="password"
          placeholder={provider.name === "ollama" ? "(no key needed)" : "API key (sk-…)"}
          value={provider.apiKey ?? ""}
          onChange={(e) => setProvider({ ...provider, apiKey: e.target.value })}
          disabled={provider.name === "ollama"}
          className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 font-mono text-xs disabled:opacity-50"
        />
        <input
          type="text"
          placeholder={defaultModelFor(provider.name)}
          value={provider.model ?? ""}
          onChange={(e) => setProvider({ ...provider, model: e.target.value || undefined })}
          className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 font-mono text-xs"
        />
        <input
          type="text"
          placeholder={defaultBaseURLFor(provider.name) ?? "(default endpoint)"}
          value={provider.baseURL ?? ""}
          onChange={(e) => setProvider({ ...provider, baseURL: e.target.value || undefined })}
          className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-2 py-1.5 font-mono text-xs"
        />
      </div>
    </div>
  );
}

function defaultModelFor(name: ProviderConfig["name"]): string {
  switch (name) {
    case "anthropic":
      return "claude-opus-4-7";
    case "openai":
      return "gpt-4o";
    case "ollama":
      return "llama3.1";
  }
}

function defaultBaseURLFor(name: ProviderConfig["name"]): string | null {
  if (name === "ollama") return "http://localhost:11434/v1";
  return null;
}
