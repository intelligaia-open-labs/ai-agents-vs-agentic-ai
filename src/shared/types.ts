export type ScenarioId = "A" | "B" | "C";

export type BlastRadius = "low" | "medium" | "high";

export interface Incident {
  scenarioId: ScenarioId;
  title: string;
  alertSummary: string;
  service: string;
  fingerprint: string;
  groundTruthRootCause: string;
  groundTruthResolution: string;
  whatThisIllustrates: string;
}

export interface MetricSnapshot {
  service: string;
  cpu_pct: number;
  memory_pct: number;
  error_rate_pct: number;
  p95_latency_ms: number;
  request_rate_rps: number;
  db_pool_in_use: number | null;
  db_pool_size: number | null;
}

export interface Deploy {
  id: string;
  service: string;
  minutes_ago: number;
  commit: string;
  author: string;
  summary: string;
}

export interface ConfigChange {
  id: string;
  service: string;
  minutes_ago: number;
  field: string;
  old_value: string;
  new_value: string;
  author: string;
}

export interface LogSearchResult {
  service: string;
  pattern: string;
  total_matches: number;
  sample_lines: string[];
}

export interface DependencyStatus {
  name: string;
  type: "service" | "third_party" | "datastore";
  status: "healthy" | "degraded" | "down";
  error_rate_pct: number;
  notes: string;
}

export interface ActionResult {
  action: string;
  target: string;
  status: "executed" | "blocked_awaiting_approval" | "denied" | "error";
  effect: string;
  post_action_metric_p95_ms?: number;
}

export interface AuditEntry {
  ts: string;
  actor: "AI Agent" | "Agentic AI";
  scenario: ScenarioId;
  step: number;
  phase:
    | "ingest"
    | "plan"
    | "investigate"
    | "reflect"
    | "decide"
    | "governance_gate"
    | "act"
    | "verify"
    | "escalate";
  summary: string;
  rationale?: string;
  confidence?: number;
  blast_radius?: BlastRadius;
  hitl_required?: boolean;
  hitl_outcome?: "approved" | "denied";
  tool?: string;
  tool_input?: unknown;
  tool_output_summary?: string;
}

export interface RunOutcome {
  actor: "AI Agent" | "Agentic AI";
  scenario: ScenarioId;
  resolved: boolean;
  resolution: string;
  totalSteps: number;
  toolCalls: number;
  llmCalls: number;
  hitlInvocations: number;
  rootCauseIdentified: boolean;
  audit: AuditEntry[];
}
