import type { Incident, ScenarioId } from "./types.js";

export const SCENARIOS: Record<ScenarioId, Incident> = {
  A: {
    scenarioId: "A",
    title: "Deploy-induced latency spike on api-gateway",
    service: "api-gateway",
    fingerprint: "p95_latency_high",
    alertSummary:
      "PagerDuty: api-gateway p95 latency 3500ms (SLO 800ms), error rate 4.2%. Started ~12 min ago.",
    groundTruthRootCause:
      "Bad code deploy 12 min ago introduced a slow JSON serialization path on the hot route.",
    groundTruthResolution: "Rollback the deploy. Confidence in fit is high.",
    whatThisIllustrates:
      "When the incident matches the runbook, a bounded AI Agent is sufficient. Both systems will succeed; the Agent will do it faster and cheaper.",
  },
  B: {
    scenarioId: "B",
    title: "Config-induced DB pool exhaustion on checkout-svc",
    service: "checkout-svc",
    fingerprint: "p95_latency_high",
    alertSummary:
      "PagerDuty: checkout-svc p95 latency 8000ms (SLO 1200ms), error rate 18%. Started ~15 min ago.",
    groundTruthRootCause:
      "Config change 15 min ago reduced db.pool_size from 50 → 10. Connection pool is exhausted; queries are queueing.",
    groundTruthResolution:
      "Rollback the config change. This action touches shared infrastructure (blast radius: medium) and should be human-approved.",
    whatThisIllustrates:
      "The runbook expects a code deploy. The actual cause is a config change. The Agent will not find it and escalates. The Agentic system reasons across signals, finds the config change, proposes a fix, and requests human approval before acting.",
  },
  C: {
    scenarioId: "C",
    title: "Upstream dependency degradation on payments-svc",
    service: "payments-svc",
    fingerprint: "p95_latency_high",
    alertSummary:
      "PagerDuty: payments-svc p95 latency 12000ms (SLO 2000ms), error rate 11%. Started ~8 min ago.",
    groundTruthRootCause:
      "Third-party dependency stripe-api is returning 503s. payments-svc has no automatic fallback enabled.",
    groundTruthResolution:
      "Enable the cached-mode fallback circuit. Touches customer-facing checkout flow (blast radius: medium) and should be human-approved.",
    whatThisIllustrates:
      "Neither code nor config changed. The fix is a graceful-degradation path. The Agent has no matching rule and escalates. The Agentic system traces the dependency, proposes the fallback, and asks for approval.",
  },
};

export function listScenarios(): Incident[] {
  return Object.values(SCENARIOS);
}
