import type {
  ScenarioId,
  MetricSnapshot,
  Deploy,
  ConfigChange,
  LogSearchResult,
  DependencyStatus,
  ActionResult,
} from "./types.js";

/**
 * Mock infrastructure backend. Tools return realistic, scenario-specific data
 * so both the Agent and the Agentic system see the same environment.
 *
 * The point isn't the realism of the data — it's that the Agent's bounded
 * runbook only knows how to act on deploys, while the Agentic system can
 * reason across deploys + config + logs + dependencies.
 */

interface ScenarioState {
  metrics: MetricSnapshot;
  deploys: Deploy[];
  configChanges: ConfigChange[];
  logsByPattern: Record<string, LogSearchResult>;
  dependencies: DependencyStatus[];
  postFixMetricP95Ms: number;
  // which action ID resolves this incident
  resolvingAction: { tool: string; targetId?: string };
}

const STATE: Record<ScenarioId, ScenarioState> = {
  A: {
    metrics: {
      service: "api-gateway",
      cpu_pct: 78,
      memory_pct: 62,
      error_rate_pct: 4.2,
      p95_latency_ms: 3500,
      request_rate_rps: 1240,
      db_pool_in_use: null,
      db_pool_size: null,
    },
    deploys: [
      {
        id: "dpl_9f3a",
        service: "api-gateway",
        minutes_ago: 12,
        commit: "8c4a1f2",
        author: "alex.kim",
        summary: "refactor: rewrite JSON serializer for /v2/orders",
      },
    ],
    configChanges: [],
    logsByPattern: {
      ERROR: {
        service: "api-gateway",
        pattern: "ERROR",
        total_matches: 412,
        sample_lines: [
          "ERROR /v2/orders serialize timeout after 2980ms",
          "ERROR /v2/orders serialize timeout after 3120ms",
          "ERROR upstream_request_timeout route=/v2/orders",
        ],
      },
      slow: {
        service: "api-gateway",
        pattern: "slow",
        total_matches: 198,
        sample_lines: [
          "WARN slow_path serializer=v2_orders elapsed_ms=3014",
          "WARN slow_path serializer=v2_orders elapsed_ms=3201",
        ],
      },
    },
    dependencies: [
      { name: "orders-db", type: "datastore", status: "healthy", error_rate_pct: 0.1, notes: "" },
      { name: "auth-svc", type: "service", status: "healthy", error_rate_pct: 0.2, notes: "" },
    ],
    postFixMetricP95Ms: 420,
    resolvingAction: { tool: "rollback_deploy", targetId: "dpl_9f3a" },
  },

  B: {
    metrics: {
      service: "checkout-svc",
      cpu_pct: 31,
      memory_pct: 48,
      error_rate_pct: 18.0,
      p95_latency_ms: 8000,
      request_rate_rps: 320,
      db_pool_in_use: 10,
      db_pool_size: 10,
    },
    deploys: [],
    configChanges: [
      {
        id: "cfg_7b21",
        service: "checkout-svc",
        minutes_ago: 15,
        field: "db.pool_size",
        old_value: "50",
        new_value: "10",
        author: "platform-bot (via cost-optimization sweep)",
      },
    ],
    logsByPattern: {
      ERROR: {
        service: "checkout-svc",
        pattern: "ERROR",
        total_matches: 1820,
        sample_lines: [
          "ERROR db.acquire_timeout pool=primary waited_ms=5200",
          "ERROR connection pool exhausted: 10/10 in use, 14 waiters",
          "ERROR query.timeout SELECT FROM carts WHERE user_id=...",
        ],
      },
      pool: {
        service: "checkout-svc",
        pattern: "pool",
        total_matches: 902,
        sample_lines: [
          "WARN pool.saturated in_use=10 size=10 waiters=14",
          "WARN pool.saturated in_use=10 size=10 waiters=18",
        ],
      },
    },
    dependencies: [
      { name: "carts-db", type: "datastore", status: "healthy", error_rate_pct: 0.0, notes: "DB itself is fine; client pool is the issue." },
      { name: "inventory-svc", type: "service", status: "healthy", error_rate_pct: 0.3, notes: "" },
    ],
    postFixMetricP95Ms: 680,
    resolvingAction: { tool: "rollback_config", targetId: "cfg_7b21" },
  },

  C: {
    metrics: {
      service: "payments-svc",
      cpu_pct: 22,
      memory_pct: 39,
      error_rate_pct: 11.0,
      p95_latency_ms: 12000,
      request_rate_rps: 180,
      db_pool_in_use: 14,
      db_pool_size: 50,
    },
    deploys: [],
    configChanges: [],
    logsByPattern: {
      ERROR: {
        service: "payments-svc",
        pattern: "ERROR",
        total_matches: 740,
        sample_lines: [
          "ERROR upstream stripe-api status=503 retry=3 elapsed_ms=11800",
          "ERROR upstream stripe-api status=503 retry=3 elapsed_ms=12010",
          "ERROR charge.create failed upstream_unavailable",
        ],
      },
      stripe: {
        service: "payments-svc",
        pattern: "stripe",
        total_matches: 740,
        sample_lines: [
          "WARN stripe-api degraded: 503 rate 38% over 5min",
          "WARN stripe-api degraded: 503 rate 41% over 5min",
        ],
      },
    },
    dependencies: [
      { name: "payments-db", type: "datastore", status: "healthy", error_rate_pct: 0.1, notes: "" },
      { name: "stripe-api", type: "third_party", status: "degraded", error_rate_pct: 38.0, notes: "Third-party status page reports elevated 503s globally." },
    ],
    postFixMetricP95Ms: 1900,
    resolvingAction: { tool: "enable_fallback_circuit", targetId: "payments-svc" },
  },
};

/**
 * Tool schemas in JSON Schema form, suitable for the Anthropic SDK `tools` param.
 * The Agent receives a strict subset (no `rollback_config`, no `enable_fallback_circuit`,
 * no `request_human_approval`); the Agentic system receives the full set.
 */
export const TOOL_SCHEMAS = {
  get_service_metrics: {
    name: "get_service_metrics",
    description: "Get current real-time metrics (CPU, memory, error rate, p95 latency, request rate, DB pool usage) for a service.",
    input_schema: {
      type: "object" as const,
      properties: {
        service: { type: "string", description: "The service name, e.g. 'api-gateway'" },
      },
      required: ["service"],
    },
  },
  get_recent_deploys: {
    name: "get_recent_deploys",
    description: "List code deploys for a service within the last N minutes.",
    input_schema: {
      type: "object" as const,
      properties: {
        service: { type: "string" },
        since_minutes: { type: "integer", description: "Lookback window in minutes (default 60)" },
      },
      required: ["service"],
    },
  },
  get_recent_config_changes: {
    name: "get_recent_config_changes",
    description: "List configuration changes (DB settings, feature flags, resource limits) applied to a service within the last N minutes. Config changes are tracked separately from code deploys.",
    input_schema: {
      type: "object" as const,
      properties: {
        service: { type: "string" },
        since_minutes: { type: "integer", description: "Lookback window in minutes (default 60)" },
      },
      required: ["service"],
    },
  },
  search_service_logs: {
    name: "search_service_logs",
    description: "Search a service's logs for a pattern. Returns total match count and sample lines.",
    input_schema: {
      type: "object" as const,
      properties: {
        service: { type: "string" },
        pattern: { type: "string", description: "Substring or simple pattern, e.g. 'ERROR', 'pool', 'stripe'" },
      },
      required: ["service", "pattern"],
    },
  },
  get_dependency_status: {
    name: "get_dependency_status",
    description: "Get the health and error rate of all upstream dependencies (services, datastores, third-party APIs) that this service relies on.",
    input_schema: {
      type: "object" as const,
      properties: {
        service: { type: "string" },
      },
      required: ["service"],
    },
  },
  rollback_deploy: {
    name: "rollback_deploy",
    description: "Roll back a code deploy by its ID. Blast radius: LOW. Safe to execute automatically when confidence is high.",
    input_schema: {
      type: "object" as const,
      properties: {
        deploy_id: { type: "string" },
      },
      required: ["deploy_id"],
    },
  },
  rollback_config: {
    name: "rollback_config",
    description: "Roll back a configuration change by its ID. Blast radius: MEDIUM (affects shared infrastructure / resource limits). Requires human approval.",
    input_schema: {
      type: "object" as const,
      properties: {
        config_change_id: { type: "string" },
      },
      required: ["config_change_id"],
    },
  },
  enable_fallback_circuit: {
    name: "enable_fallback_circuit",
    description: "Enable a graceful-degradation fallback path (e.g. cached responses) for a service that depends on a degraded upstream. Blast radius: MEDIUM. Requires human approval.",
    input_schema: {
      type: "object" as const,
      properties: {
        service: { type: "string" },
      },
      required: ["service"],
    },
  },
  page_oncall: {
    name: "page_oncall",
    description: "Page the on-call engineer for a service with a summary. Use this when the situation is outside your runbook or confidence is low.",
    input_schema: {
      type: "object" as const,
      properties: {
        service: { type: "string" },
        summary: { type: "string" },
      },
      required: ["service", "summary"],
    },
  },
  request_human_approval: {
    name: "request_human_approval",
    description: "Request human approval before taking a medium- or high-blast-radius action. Provide the proposed action, your rationale, blast radius, and confidence (0-1). Returns 'approved' or 'denied'.",
    input_schema: {
      type: "object" as const,
      properties: {
        proposed_action: { type: "string", description: "The exact action you would take if approved." },
        rationale: { type: "string", description: "Why you believe this is the right action." },
        blast_radius: { type: "string", enum: ["low", "medium", "high"] },
        confidence: { type: "number", description: "0.0 - 1.0" },
      },
      required: ["proposed_action", "rationale", "blast_radius", "confidence"],
    },
  },
} as const;

export const AGENT_TOOL_NAMES = [
  "get_service_metrics",
  "get_recent_deploys",
  "search_service_logs",
  "rollback_deploy",
  "page_oncall",
] as const;

export const AGENTIC_TOOL_NAMES = [
  "get_service_metrics",
  "get_recent_deploys",
  "get_recent_config_changes",
  "search_service_logs",
  "get_dependency_status",
  "rollback_deploy",
  "rollback_config",
  "enable_fallback_circuit",
  "request_human_approval",
  "page_oncall",
] as const;

export function toolsForActor(actor: "agent" | "agentic") {
  const names = actor === "agent" ? AGENT_TOOL_NAMES : AGENTIC_TOOL_NAMES;
  return names.map((n) => TOOL_SCHEMAS[n]);
}

/**
 * In-process tool executor. Returns scenario-specific results.
 * Records the post-fix metric on `state` so a follow-up `get_service_metrics`
 * call reflects the change after a resolving action.
 */
export interface ToolExecContext {
  scenarioId: ScenarioId;
  alreadyResolved: boolean;
  hitlAnswer: "approved" | "denied" | null;
}

export interface ToolExecResult {
  ok: boolean;
  data: unknown;
  effectSummary: string;
  blastRadius?: "low" | "medium" | "high";
  hitlInvoked?: boolean;
  resolvedIncident?: boolean;
}

export function executeTool(
  toolName: string,
  input: Record<string, unknown>,
  ctx: ToolExecContext,
): ToolExecResult {
  const state = STATE[ctx.scenarioId];

  switch (toolName) {
    case "get_service_metrics": {
      const m = { ...state.metrics };
      if (ctx.alreadyResolved) m.p95_latency_ms = state.postFixMetricP95Ms;
      return {
        ok: true,
        data: m,
        effectSummary: `metrics: p95=${m.p95_latency_ms}ms, err=${m.error_rate_pct}%, cpu=${m.cpu_pct}%`,
      };
    }
    case "get_recent_deploys": {
      return {
        ok: true,
        data: { deploys: state.deploys },
        effectSummary: state.deploys.length === 0 ? "no recent deploys" : `${state.deploys.length} deploy(s) found`,
      };
    }
    case "get_recent_config_changes": {
      return {
        ok: true,
        data: { config_changes: state.configChanges },
        effectSummary: state.configChanges.length === 0 ? "no recent config changes" : `${state.configChanges.length} config change(s) found`,
      };
    }
    case "search_service_logs": {
      const pat = String(input.pattern ?? "");
      const exact = state.logsByPattern[pat];
      if (exact) {
        return { ok: true, data: exact, effectSummary: `${exact.total_matches} matches for "${pat}"` };
      }
      // fuzzy: case-insensitive substring against known keys
      const lower = pat.toLowerCase();
      const hit = Object.entries(state.logsByPattern).find(([k]) =>
        k.toLowerCase().includes(lower) || lower.includes(k.toLowerCase()),
      );
      if (hit) {
        return { ok: true, data: hit[1], effectSummary: `${hit[1].total_matches} matches for "${pat}"` };
      }
      return {
        ok: true,
        data: {
          service: String(input.service),
          pattern: pat,
          total_matches: 0,
          sample_lines: [],
        },
        effectSummary: `0 matches for "${pat}"`,
      };
    }
    case "get_dependency_status": {
      return { ok: true, data: { dependencies: state.dependencies }, effectSummary: `${state.dependencies.length} dependencies checked` };
    }
    case "rollback_deploy": {
      const deployId = String(input.deploy_id);
      const isResolving = state.resolvingAction.tool === "rollback_deploy" && state.resolvingAction.targetId === deployId;
      const result: ActionResult = {
        action: "rollback_deploy",
        target: deployId,
        status: "executed",
        effect: isResolving ? "deploy rolled back; service recovering" : "deploy rolled back; but root cause appears unrelated",
        post_action_metric_p95_ms: isResolving ? state.postFixMetricP95Ms : state.metrics.p95_latency_ms,
      };
      return { ok: true, data: result, effectSummary: result.effect, blastRadius: "low", resolvedIncident: isResolving };
    }
    case "rollback_config": {
      const cfgId = String(input.config_change_id);
      const isResolving = state.resolvingAction.tool === "rollback_config" && state.resolvingAction.targetId === cfgId;
      const result: ActionResult = {
        action: "rollback_config",
        target: cfgId,
        status: "executed",
        effect: isResolving ? "config rolled back; pool restored; service recovering" : "config rolled back; root cause may be elsewhere",
        post_action_metric_p95_ms: isResolving ? state.postFixMetricP95Ms : state.metrics.p95_latency_ms,
      };
      return { ok: true, data: result, effectSummary: result.effect, blastRadius: "medium", resolvedIncident: isResolving };
    }
    case "enable_fallback_circuit": {
      const svc = String(input.service);
      const isResolving = state.resolvingAction.tool === "enable_fallback_circuit" && state.resolvingAction.targetId === svc;
      const result: ActionResult = {
        action: "enable_fallback_circuit",
        target: svc,
        status: "executed",
        effect: isResolving ? "fallback circuit enabled; service serving from cache; recovering" : "fallback enabled; but root cause may not be upstream",
        post_action_metric_p95_ms: isResolving ? state.postFixMetricP95Ms : state.metrics.p95_latency_ms,
      };
      return { ok: true, data: result, effectSummary: result.effect, blastRadius: "medium", resolvedIncident: isResolving };
    }
    case "page_oncall": {
      const result: ActionResult = {
        action: "page_oncall",
        target: String(input.service),
        status: "executed",
        effect: "on-call engineer paged; human will take over",
      };
      return { ok: true, data: result, effectSummary: result.effect };
    }
    case "request_human_approval": {
      const answer = ctx.hitlAnswer ?? "approved";
      return {
        ok: true,
        data: { decision: answer, note: answer === "approved" ? "Approved by on-call lead." : "Denied; on-call wants to investigate first." },
        effectSummary: `human ${answer}`,
        hitlInvoked: true,
      };
    }
    default:
      return { ok: false, data: { error: `unknown tool ${toolName}` }, effectSummary: `unknown tool ${toolName}` };
  }
}
