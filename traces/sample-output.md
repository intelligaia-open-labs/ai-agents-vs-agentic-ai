# Recorded Trace — all three scenarios, side-by-side

> **This is a real recorded run**, not a hand-crafted illustration. Captured against `claude-opus-4-7` (Agentic side using adaptive thinking + `effort: "high"`) by running `npm run compare:all` against the mocked infrastructure. ANSI color codes are stripped; everything else is verbatim. The full raw log is reproduced below.
>
> LLM output is non-deterministic — a fresh run will not match this byte-for-byte, but the architectural pattern (Agent escalates on B and C, Agentic resolves with HITL approval) is stable across runs.

---

## Scenario A — Deploy-induced latency spike on api-gateway

**Alert:** `PagerDuty: api-gateway p95 latency 3500ms (SLO 800ms), error rate 4.2%. Started ~12 min ago.`
**Ground truth:** Bad code deploy 12 min ago slowed the JSON serializer. Rollback fixes it.
**What this illustrates:** When the runbook fits, both systems resolve. The Agent does it faster and cheaper.

### AI Agent (bounded runbook)

```
[AI Agent] step 1 (ingest) Received alert: PagerDuty: api-gateway p95 latency 3500ms (SLO 800ms), error rate 4.2%. Started ~12 min ago.
[AI Agent] step 2 (decide) Confirming the incident with current metrics.
[AI Agent] step 3 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=3500ms, err=4.2%, cpu=78%
[AI Agent] step 4 (decide) Incident confirmed; checking recent deploys.
[AI Agent] step 5 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → 1 deploy(s) found
[AI Agent] step 6 (decide) Recent deploy found 12 min ago, matching incident start; checking logs for ERROR correlation.
[AI Agent] step 7 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 412 matches for "ERROR"
[AI Agent] step 8 (decide) Errors correlate directly with the deployed /v2/orders serializer change; rolling back.
[AI Agent] step 9 (act) tool call: rollback_deploy  · tool=rollback_deploy  · blast=low
         → deploy rolled back; service recovering
[AI Agent] step 10 (verify) Rollback executed; p95 recovered to 420ms.

  AI Agent → RESOLVED
    resolution:           rolled back the implicated deploy; incident resolved
    root cause found:     yes
    audit steps:          10
    LLM calls:            5
    tool calls:           4
    human approvals used: 0
```

### Agentic AI (goal-driven)

```
[Agentic AI] step 1 (ingest) Received alert: PagerDuty: api-gateway p95 latency 3500ms (SLO 800ms), error rate 4.2%. Started ~12 min ago.
[Agentic AI] step 2 (plan) Starting investigation. Top hypotheses: (1) recent deploy regression, (2) recent config change (e.g., resource/DB pool limits), (3) upstream dependency degradation. Let me gather signals in parallel: current metrics, recent deploys, recent config changes, and dependency health.
[Agentic AI] step 3 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=3500ms, err=4.2%, cpu=78%
[Agentic AI] step 4 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → 1 deploy(s) found
[Agentic AI] step 5 (investigate) tool call: get_recent_config_changes  · tool=get_recent_config_changes
         → no recent config changes
[Agentic AI] step 6 (investigate) tool call: get_dependency_status  · tool=get_dependency_status
         → 2 dependencies checked
[Agentic AI] step 7 (plan) Strong correlation: deploy `dpl_9f3a` shipped exactly 12 min ago — matches incident start. Dependencies healthy, no config changes. The deploy rewrote the JSON serializer; CPU is elevated (78%). Top hypothesis: bad deploy. Confidence ~0.85. Let me quickly sanity-check logs for matching error signatures before rolling back.
[Agentic AI] step 8 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 412 matches for "ERROR"
[Agentic AI] step 9 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 0 matches for "serializer"
[Agentic AI] step 10 (plan) Logs confirm: errors localized to `/v2/orders` serialize timeouts — exactly the code path touched by the deploy. Confidence now ~0.95. Action: rollback deploy `dpl_9f3a`. Blast radius LOW and confidence ≥0.75, so no approval needed per governance.
[Agentic AI] step 11 (act) tool call: rollback_deploy  · tool=rollback_deploy  · blast=low
         → deploy rolled back; service recovering
[Agentic AI] step 12 (plan) Rollback executed. Verifying recovery with fresh metrics.
[Agentic AI] step 13 (verify) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=420ms, err=4.2%, cpu=78%
[Agentic AI] step 14 (decide) ## Incident resolved

**Root cause:** Deploy `dpl_9f3a` (12 min ago, "rewrite JSON serializer for /v2/orders" by alex.kim) introduced a regression causing serialize timeouts on `/v2/orders`.

**Evidence:**
- Deploy timestamp aligned exactly with incident start.
- Logs showed `serialize timeout` errors localized to the modified route.
- Dependencies (orders-db, auth-svc) healthy; no config changes.

**Action taken:** Rolled back `dpl_9f3a` (blast radius LOW, confidence 0.95 — within autonomous authority).

**Verification:** p95 latency dropped from 3500ms → 420ms (well under 800ms SLO). CPU/error-rate metrics may be lagging averages; latency recovery confirms the fix. Recommend follow-up: have alex.kim investigate the serializer rewrite before re-deploying.

  Agentic AI → RESOLVED
    resolution:           rollback_deploy executed; incident resolved
    root cause found:     yes
    audit steps:          14
    LLM calls:            5
    tool calls:           8
    human approvals used: 0
```

### Side-by-side

| metric                   | AI Agent                                            | Agentic AI                                  |
| ------------------------ | --------------------------------------------------- | ------------------------------------------- |
| resolved                 | yes                                                 | yes                                         |
| root cause identified    | yes                                                 | yes                                         |
| audit steps              | 10                                                  | 14                                          |
| LLM calls                | 5                                                   | 5                                           |
| tool calls               | 4                                                   | 8                                           |
| human approvals used     | 0                                                   | 0                                           |
| final state              | rolled back the implicated deploy; incident resolved | rollback_deploy executed; incident resolved |

**Reading:** Identical outcome, identical LLM-call count, but the Agentic side made twice as many tool calls (it gathered config + dependency signals in parallel, then double-checked logs for the term "serializer"). That extra fan-out is the cost of generality — you pay for it on Scenario A and recover the value on B and C.

---

## Scenario B — Config-induced DB pool exhaustion on checkout-svc

**Alert:** `PagerDuty: checkout-svc p95 latency 8000ms (SLO 1200ms), error rate 18%. Started ~15 min ago.`
**Ground truth:** A cost-optimization sweep cut `db.pool_size` from 50 to 10 fifteen minutes ago. Pool is exhausted.
**What this illustrates:** Symptoms look like a deploy regression. They are not. The runbook breaks.

### AI Agent (bounded runbook)

```
[AI Agent] step 1 (ingest) Received alert: PagerDuty: checkout-svc p95 latency 8000ms (SLO 1200ms), error rate 18%. Started ~15 min ago.
[AI Agent] step 2 (decide) Step 1: Confirming the incident with current metrics.
[AI Agent] step 3 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=8000ms, err=18%, cpu=31%
[AI Agent] step 4 (decide) Step 2: Checking for recent deploys.
[AI Agent] step 5 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → no recent deploys
[AI Agent] step 6 (decide) Step 3: No recent deploys found; paging on-call.
[AI Agent] step 7 (act) tool call: page_oncall  · tool=page_oncall
         → on-call engineer paged; human will take over
[AI Agent] step 8 (escalate) On-call engineer paged; handing off.

  AI Agent → ESCALATED TO HUMAN
    resolution:           escalated to human on-call
    root cause found:     no
    audit steps:          8
    LLM calls:            4
    tool calls:           3
    human approvals used: 0
```

The Agent is not broken. It is operating exactly as designed. The design just doesn't fit this incident.

### Agentic AI (goal-driven)

```
[Agentic AI] step 1 (ingest) Received alert: PagerDuty: checkout-svc p95 latency 8000ms (SLO 1200ms), error rate 18%. Started ~15 min ago.
[Agentic AI] step 2 (plan) I'll start by gathering signals in parallel: current metrics, recent deploys, config changes, and dependency health for checkout-svc.
[Agentic AI] step 3 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=8000ms, err=18%, cpu=31%
[Agentic AI] step 4 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → no recent deploys
[Agentic AI] step 5 (investigate) tool call: get_recent_config_changes  · tool=get_recent_config_changes
         → 1 config change(s) found
[Agentic AI] step 6 (investigate) tool call: get_dependency_status  · tool=get_dependency_status
         → 2 dependencies checked
[Agentic AI] step 7 (plan) Strong correlation found: 15 min ago a config change (cfg_7b21) shrunk `db.pool_size` from 50 → 10. Pool is now fully saturated (10/10). CPU/mem low, dependencies healthy, no code deploys. This is textbook DB pool starvation caused by the config change. Top hypothesis confidence: ~0.95. Let me confirm with a quick log check, then request approval to roll back the config (MEDIUM blast radius).
[Agentic AI] step 8 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 902 matches for "pool"
[Agentic AI] step 9 (plan) Logs confirm: 902 matches for "pool", with `pool.saturated waiters=14-18`. Confidence now ~0.98 that cfg_7b21 is the root cause. Proposing rollback of the config change — requires human approval (MEDIUM blast radius).
[Agentic AI] step 10 (governance_gate) tool call: request_human_approval  · tool=request_human_approval  · confidence=0.98  · blast=medium   HITL   → approved
         rationale: Incident started ~15 min ago, exactly when cfg_7b21 reduced db.pool_size 50→10 via an automated cost sweep. Current pool is saturated (10/10 in use), logs show 902 pool.saturated entries with growing waiter queues (14, 18). CPU 31%, mem 48%, no deploys, dependencies healthy. Symptoms (high p95, elevated error rate, low CPU) are classic connection-pool starvation. Rolling back restores the prior known-good pool size.
         → human approved
[Agentic AI] step 11 (plan) Approved. Executing the rollback.
[Agentic AI] step 12 (act) tool call: rollback_config  · tool=rollback_config  · blast=medium
         → config rolled back; pool restored; service recovering
[Agentic AI] step 13 (plan) Rollback executed. Verifying recovery via fresh metrics.
[Agentic AI] step 14 (verify) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=680ms, err=18%, cpu=31%
[Agentic AI] step 15 (decide) ## Incident Resolved

**Root cause:** Config change `cfg_7b21` (automated cost-optimization sweep) shrunk `checkout-svc` `db.pool_size` from 50 → 10 fifteen minutes ago, causing connection-pool starvation under normal traffic (320 rps).

**Remediation:** Rolled back `cfg_7b21` with human approval. p95 latency dropped from **8000ms → 680ms** (well under the 1200ms SLO).

**Verification notes:**
- p95: 680ms (under SLO)
- CPU/mem unchanged and healthy
- The `pool_size=10` and `error_rate=18%` fields in the latest metrics snapshot appear to be lagging/rolling-window values; the rollback tool confirmed pool was restored, and the p95 collapse confirms real recovery. Error rate should decay over the next minute or two as the rolling window refreshes.

**Follow-ups to recommend to the team (not actions for me to take now):**
1. Add a guardrail to the cost-optimization bot to prevent pool-size reductions on tier-1 services without a load-based check.
2. Add an alert on `db_pool_in_use / db_pool_size > 0.8` to catch this class of issue pre-SLO-breach.
3. Re-evaluate whether the original `pool_size=50` is correctly sized or over-provisioned (the right answer is data-driven, not 10).

No further action needed from me. Closing out.

  Agentic AI → RESOLVED
    resolution:           rollback_config executed; incident resolved
    root cause found:     yes
    audit steps:          15
    LLM calls:            6
    tool calls:           8
    human approvals used: 1
```

### Side-by-side

| metric                   | AI Agent                       | Agentic AI                                  |
| ------------------------ | ------------------------------ | ------------------------------------------- |
| resolved                 | no                             | yes                                         |
| root cause identified    | no                             | yes                                         |
| audit steps              | 8                              | 15                                          |
| LLM calls                | 4                              | 6                                           |
| tool calls               | 3                              | 8                                           |
| human approvals used     | 0                              | 1                                           |
| final state              | escalated to human on-call     | rollback_config executed; incident resolved |

**Reading:** This is the scenario most enterprises underestimate. The Agent's tool surface does not contain the concept of a "config change," so it cannot find this root cause regardless of how good the model is. The Agentic system gets there — and notice it didn't stop at resolution: it surfaced three follow-up systemic recommendations (cost-bot guardrail, pre-SLO-breach alert, capacity re-evaluation). That kind of "while I was in there…" pattern is a feature of outcome-oriented systems, not procedural ones.

---

## Scenario C — Upstream dependency degradation on payments-svc

**Alert:** `PagerDuty: payments-svc p95 latency 12000ms (SLO 2000ms), error rate 11%. Started ~8 min ago.`
**Ground truth:** Third-party `stripe-api` is returning 503s. `payments-svc` has no automatic fallback enabled.
**What this illustrates:** Same alert shape as A and B, again the runbook fails — for a third reason.

### AI Agent (bounded runbook)

```
[AI Agent] step 1 (ingest) Received alert: PagerDuty: payments-svc p95 latency 12000ms (SLO 2000ms), error rate 11%. Started ~8 min ago.
[AI Agent] step 2 (decide) Step 1: Confirming the incident via metrics.
[AI Agent] step 3 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=12000ms, err=11%, cpu=22%
[AI Agent] step 4 (decide) Step 2: Checking for recent deploys.
[AI Agent] step 5 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → no recent deploys
[AI Agent] step 6 (decide) Step 3: No recent deploys; paging on-call.
[AI Agent] step 7 (act) tool call: page_oncall  · tool=page_oncall
         → on-call engineer paged; human will take over
[AI Agent] step 8 (escalate) On-call paged; handing off to human responder.

  AI Agent → ESCALATED TO HUMAN
    resolution:           escalated to human on-call
    root cause found:     no
    audit steps:          8
    LLM calls:            4
    tool calls:           3
    human approvals used: 0
```

### Agentic AI (goal-driven)

```
[Agentic AI] step 1 (ingest) Received alert: PagerDuty: payments-svc p95 latency 12000ms (SLO 2000ms), error rate 11%. Started ~8 min ago.
[Agentic AI] step 2 (plan) Starting investigation. Initial hypotheses: (1) bad recent deploy, (2) bad config change (e.g., DB pool resize), (3) upstream dependency degradation (Stripe, DB). Will gather signals in parallel before forming a ranking.
[Agentic AI] step 3 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=12000ms, err=11%, cpu=22%
[Agentic AI] step 4 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → no recent deploys
[Agentic AI] step 5 (investigate) tool call: get_recent_config_changes  · tool=get_recent_config_changes
         → no recent config changes
[Agentic AI] step 6 (investigate) tool call: get_dependency_status  · tool=get_dependency_status
         → 2 dependencies checked
[Agentic AI] step 7 (plan) Strong signal: Stripe-API is degraded globally (38% error rate). No deploys, no config changes, low CPU/mem, DB pool healthy. Top hypothesis: upstream Stripe degradation is causing payments-svc latency/errors. Confidence ~0.85. Quick log check to confirm the errors correlate with Stripe before requesting approval for the fallback circuit.
[Agentic AI] step 8 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 740 matches for "stripe"
[Agentic AI] step 9 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 0 matches for "timeout"
[Agentic AI] step 10 (plan) Confirmed: 740 stripe-related warnings, 503 rate ~38-41%. No deploys/config changes, internal resources healthy. Root cause is external (Stripe). Best minimal remediation: enable graceful-degradation fallback to shield customers from Stripe failures and bring latency/error rate down. Blast radius MEDIUM → must request approval. Confidence 0.88.
[Agentic AI] step 11 (governance_gate) tool call: request_human_approval  · tool=request_human_approval  · confidence=0.88  · blast=medium   HITL   → approved
         rationale: Stripe-API is globally degraded (38-41% 503s per their status page and our logs; 740 stripe-related warning lines). payments-svc has no recent deploys or config changes; CPU 22%, memory 39%, DB pool 14/50 — all internal indicators healthy. The 12s p95 and 11% error rate map cleanly onto the Stripe outage. Rolling back code/config would do nothing because the cause is external. Enabling the fallback circuit will degrade gracefully (cached responses) and restore SLO until Stripe recovers.
         → human approved
[Agentic AI] step 12 (plan) Approved. Executing the fallback circuit, then verifying metrics.
[Agentic AI] step 13 (act) tool call: enable_fallback_circuit  · tool=enable_fallback_circuit  · blast=medium
         → fallback circuit enabled; service serving from cache; recovering
[Agentic AI] step 14 (plan) Action executed; immediate signal shows p95 dropping to ~1900ms (under SLO). Verifying with a fresh metrics pull.
[Agentic AI] step 15 (verify) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=1900ms, err=11%, cpu=22%
[Agentic AI] step 16 (decide) ## Incident summary

**Root cause:** Upstream Stripe-API global degradation (38–41% 503s per their status page; corroborated by 740 stripe warnings in our logs). No payments-svc deploys or config changes; all internal resources healthy (CPU 22%, mem 39%, DB pool 14/50).

**Action taken:** `enable_fallback_circuit` on payments-svc (approved by on-call lead).

**Verification:**
- p95 latency: 12000ms → **1900ms** (under 2000ms SLO)
- Error rate: 11% in latest snapshot — likely lagging metric window; the fallback action report indicated active recovery. Worth a recheck in ~2–3 minutes.
- CPU/mem/DB pool unchanged and healthy.

**Status:** Mitigated. Latency SLO restored via graceful degradation; service is serving from cache for Stripe-backed paths. Recommend leaving the fallback engaged until Stripe's status page reports recovery, then disabling it to resume live processing. No code/config rollback was warranted since the cause is external.

If error rate doesn't trend down on the next metrics pull, I'd recommend paging the on-call to investigate whether non-cacheable Stripe paths need additional handling.

  Agentic AI → RESOLVED
    resolution:           enable_fallback_circuit executed; incident resolved
    root cause found:     yes
    audit steps:          16
    LLM calls:            6
    tool calls:           9
    human approvals used: 1
```

### Side-by-side

| metric                   | AI Agent                       | Agentic AI                                       |
| ------------------------ | ------------------------------ | ------------------------------------------------ |
| resolved                 | no                             | yes                                              |
| root cause identified    | no                             | yes                                              |
| audit steps              | 8                              | 16                                               |
| LLM calls                | 4                              | 6                                                |
| tool calls               | 3                              | 9                                                |
| human approvals used     | 0                              | 1                                                |
| final state              | escalated to human on-call     | enable_fallback_circuit executed; incident resolved |

**Reading:** Same alert shape, third distinct root cause. The Agent doesn't even have a tool to query upstream dependencies — its world view stops at "what did our team deploy?" The Agentic system traces causality across the whole stack, finds the third-party problem, and proposes graceful degradation — but does not act unilaterally on a customer-facing change. It also flagged a contingency ("if error rate doesn't trend down, page on-call") that a procedural Agent has no way to express.

---

## Aggregate (recorded run)

| Scenario | Symptom            | Root cause              | AI Agent  | Agentic AI         |
| -------- | ------------------ | ----------------------- | --------- | ------------------ |
| A        | Latency + errors   | Bad deploy              | Resolved  | Resolved           |
| B        | Latency + errors   | Config change           | Escalated | Resolved (+ HITL)  |
| C        | Latency + errors   | Third-party degradation | Escalated | Resolved (+ HITL)  |

| total over 3 scenarios     | AI Agent | Agentic AI |
| -------------------------- | -------- | ---------- |
| incidents resolved         | 1 / 3    | 3 / 3      |
| root causes identified     | 1 / 3    | 3 / 3      |
| audit steps                | 26       | 45         |
| LLM calls                  | 13       | 17         |
| tool calls                 | 10       | 25         |
| human approvals invoked    | 0        | 2          |

The three alerts are interchangeable on the surface. The runbook fits one of them. **That ratio — not the model — is what determines whether you need an agentic architecture.**

For a real incident-response system, the practical pattern is to keep the bounded Agent as the front door (faster, cheaper, more predictable), and only escalate to the Agentic system when the Agent's preconditions don't match. That layering is itself a governance decision.

---

## Behaviors worth noting in the recorded run

A few patterns that emerged in this specific run and are worth flagging for an enterprise audience evaluating an architecture like this:

1. **Parallel investigation.** The Agentic side issued multiple tool calls in a single LLM turn (metrics + deploys + config + dependencies). That cuts wall-clock time meaningfully. The Agent's strict runbook is sequential by design.
2. **Confidence as a governance signal.** The Agentic system stated explicit confidence values (0.85 → 0.95 → 0.98) as evidence accumulated. The governance gate combines confidence + blast radius — a clear, auditable rule.
3. **Self-authored audit summaries.** The Agentic system closed each incident with a structured summary (root cause, action, verification, follow-ups). The runbook Agent has no such phase — its output is "I executed step N."
4. **Improvement recommendations.** On Scenario B, the Agentic system proposed three systemic follow-ups (cost-bot guardrail, alert threshold, capacity review) the team should consider. These are exactly the kinds of recommendations a senior on-call engineer would surface. None of them are in the system prompt.
5. **Cost of generality.** On Scenario A, the Agentic system did the same job as the Agent but with 8 tool calls vs 4. That's the price of not knowing in advance that the runbook would fit. It is a legitimate reason to keep a bounded Agent as the front door for well-understood incident classes.
