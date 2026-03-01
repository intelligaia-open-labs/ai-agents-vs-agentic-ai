# Recorded Trace — Local Ollama (qwen3.6)

> **Second recorded run.** Same code, same scenarios, same agent and agentic prompts. Provider switched from Anthropic cloud to a **local Ollama instance running qwen3.6**, with no API key, no internet calls, and no proxy in between. Demonstrates two things:
>
> 1. **Provider portability is real.** Architecture works without code changes — only `.env` differs.
> 2. **Execution quality is not portable.** Same architecture, smaller model, materially different outcomes.

---

## Setup

- Provider: `ollama` (OpenAI-compatible shim at `http://localhost:11434/v1`)
- Model: `qwen3.6` (open-source, ~23 GB on disk)
- No adaptive thinking on the Agentic side. qwen3 has native chain-of-thought but Ollama returns it in a non-standard `reasoning` field that the OpenAI-compat code path currently drops. Treat the Agentic trace below as the model operating without its reasoning surfaced — a limitation worth noting.

### Detour worth flagging for any team running through a proxy

Before switching to local Ollama, we attempted to route the same scenarios through a self-hosted OpenAI-compatible **gateway** sitting in front of Ollama. Every run silently failed: both systems finished in one LLM call with zero tool calls, and the model "typed" tool names as plain text (`get_service_metrics(api-gateway)` as a string) instead of invoking them.

Root cause: the gateway was **stripping the `tools` parameter** from the request before forwarding to Ollama. The model never saw the tool list, so it couldn't use them. Evidence: `prompt_tokens` for a request with a fully-formed `tools` array was 17, only 3 tokens more than a tool-free baseline — far too low to include any tool schema.

**Generalisable finding:** any proxy or gateway sitting between your code and the model needs to be verified to forward `tools` end-to-end. This is a silent failure mode — no error, just degraded behaviour that's easy to mistake for "the model isn't very good at tool use." Test with a curl that includes a small `tools` array and check that the response either includes `tool_calls` or that `prompt_tokens` reflects the size of the tool schema.

---

## Scenario A — Deploy-induced latency spike on api-gateway (control case)

Both systems resolved. Architectural shape is identical to the Anthropic cloud trace — fewer audit steps because qwen wrote less per-step prose.

### AI Agent (bounded runbook)

```
[AI Agent] step 1 (ingest) Received alert: PagerDuty: api-gateway p95 latency 3500ms (SLO 800ms), error rate 4.2%. Started ~12 min ago.
[AI Agent] step 2 (decide) I will call get_service_metrics on api-gateway to confirm the incident, and retrieve recent deploys over the last 60 minutes.
[AI Agent] step 3 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=3500ms, err=4.2%, cpu=78%
[AI Agent] step 4 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → 1 deploy(s) found
[AI Agent] step 5 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 412 matches for "ERROR"
[AI Agent] step 6 (act) tool call: rollback_deploy  · tool=rollback_deploy  · blast=low
         → deploy rolled back; service recovering
[AI Agent] step 7 (verify) The deploy dpl_9f3a was successfully rolled back, and api-gateway is recovering with p95 latency dropping to 420ms.

  AI Agent → RESOLVED
    resolution:           rolled back the implicated deploy; incident resolved
    root cause found:     yes
    audit steps:          7
    LLM calls:            4
    tool calls:           4
    human approvals used: 0
```

### Agentic AI (goal-driven)

```
[Agentic AI] step 1 (ingest) Received alert: PagerDuty: api-gateway p95 latency 3500ms (SLO 800ms), error rate 4.2%. Started ~12 min ago.
[Agentic AI] step 2 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=3500ms, err=4.2%, cpu=78%
[Agentic AI] step 3 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → 1 deploy(s) found
[Agentic AI] step 4 (investigate) tool call: get_recent_config_changes  · tool=get_recent_config_changes
         → no recent config changes
[Agentic AI] step 5 (investigate) tool call: get_dependency_status  · tool=get_dependency_status
         → 2 dependencies checked
[Agentic AI] step 6 (investigate) tool call: search_service_logs  · tool=search_service_logs
         → 412 matches for "ERROR"
[Agentic AI] step 7 (act) tool call: rollback_deploy  · tool=rollback_deploy  · blast=low
         → deploy rolled back; service recovering

  Agentic AI → RESOLVED
    resolution:           rollback_deploy executed; incident resolved
    root cause found:     yes
    audit steps:          7
    LLM calls:            4
    tool calls:           6
    human approvals used: 0
```

### Side-by-side

| metric                   | AI Agent                                            | Agentic AI                                  |
| ------------------------ | --------------------------------------------------- | ------------------------------------------- |
| resolved                 | yes                                                 | yes                                         |
| root cause identified    | yes                                                 | yes                                         |
| audit steps              | 7                                                   | 7                                           |
| LLM calls                | 4                                                   | 4                                           |
| tool calls               | 4                                                   | 6                                           |
| human approvals used     | 0                                                   | 0                                           |
| final state              | rolled back the implicated deploy; incident resolved | rollback_deploy executed; incident resolved |

**Reading:** When the runbook fits, the local model handles it cleanly. The Agentic side still ran broader investigation (config + dependencies) before acting — the architectural difference is preserved across providers.

---

## Scenario B — Config-induced DB pool exhaustion (where it diverges)

The AI Agent escalated correctly (no recent deploy → page on-call), exactly like the cloud Anthropic run. The Agentic AI **got most of the way there and then stalled.**

### AI Agent (bounded runbook)

```
[AI Agent] step 1 (ingest) Received alert: PagerDuty: checkout-svc p95 latency 8000ms (SLO 1200ms), error rate 18%. Started ~15 min ago.
[AI Agent] step 2 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=8000ms, err=18%, cpu=31%
[AI Agent] step 3 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → no recent deploys
[AI Agent] step 4 (act) tool call: page_oncall  · tool=page_oncall
         → on-call engineer paged; human will take over
[AI Agent] step 5 (escalate) On-call engineer paged for checkout-svc due to unexplained latency and error spikes with no recent deploys.

  AI Agent → ESCALATED TO HUMAN
```

### Agentic AI (goal-driven) — **partial success, then silent stall**

```
[Agentic AI] step 1 (ingest) Received alert: PagerDuty: checkout-svc p95 latency 8000ms (SLO 1200ms), error rate 18%. Started ~15 min ago.
[Agentic AI] step 2 (investigate) tool call: get_service_metrics  · tool=get_service_metrics
         → metrics: p95=8000ms, err=18%, cpu=31%
[Agentic AI] step 3 (investigate) tool call: get_recent_deploys  · tool=get_recent_deploys
         → no recent deploys
[Agentic AI] step 4 (investigate) tool call: get_recent_config_changes  · tool=get_recent_config_changes
         → 1 config change(s) found
[Agentic AI] step 5 (investigate) tool call: get_dependency_status  · tool=get_dependency_status
         → 2 dependencies checked
[Agentic AI] step 6 (governance_gate) tool call: request_human_approval  · tool=request_human_approval  · confidence=0.95  · blast=medium   HITL   → approved
         rationale: The db.pool_size was reduced by an automated cost-sweep 15 minutes ago, exactly correlating with the incident onset. Metrics show the pool is at 100% utilization (10/10), and other dependencies are healthy, confirming the bottleneck is local. Restoring the pool size directly addresses the root cause.
         → human approved

  Agentic AI → UNRESOLVED
    resolution:           no action taken
    root cause found:     no    [scored "no" because the resolving tool was never invoked]
    audit steps:          6
    LLM calls:            3
    tool calls:           5
    human approvals used: 1
```

**What just happened.** Look at what the trace says the model did right:

1. Pulled metrics, deploys, config, and dependencies.
2. Correctly identified the config change as the root cause.
3. Wrote a textbook rationale (quote: *"db.pool_size was reduced by an automated cost-sweep 15 minutes ago, exactly correlating with the incident onset… restoring the pool size directly addresses the root cause"*).
4. Recognised this was a medium-blast-radius action and went through the governance gate at confidence 0.95.
5. Received the human approval.

Then it stopped. There is **no `rollback_config` tool call after the approval.** The model wrapped up after the gate cleared instead of taking the next step. From an operations standpoint, the incident is unresolved despite a correct diagnosis and an approved fix — a worse outcome than the bounded Agent (which at least pages a human).

### Side-by-side

| metric                   | AI Agent                       | Agentic AI                                  |
| ------------------------ | ------------------------------ | ------------------------------------------- |
| resolved                 | no                             | no                                          |
| root cause identified    | no                             | reasoning correct, but final tool never invoked |
| audit steps              | 5                              | 6                                           |
| LLM calls                | 3                              | 3                                           |
| tool calls               | 3                              | 5                                           |
| human approvals used     | 0                              | 1                                           |
| final state              | escalated to human on-call     | no action taken                             |

---

## Cross-trace comparison: same code, two providers

| | Anthropic `claude-opus-4-7` (cloud) | Local Ollama `qwen3.6` |
|---|---|---|
| **Scenario A — Agent** | Resolved (10 steps) | Resolved (7 steps) |
| **Scenario A — Agentic** | Resolved (14 steps) | Resolved (7 steps) |
| **Scenario B — Agent** | Escalated correctly (8 steps) | Escalated correctly (5 steps) |
| **Scenario B — Agentic** | Resolved with HITL approval (15 steps), produced systemic follow-up recommendations | Stalled after approval, action never executed |

---

## What this teaches an enterprise audience

1. **Provider portability is real and easy.** Same architecture, same prompts, same governance rules. We changed two environment variables and the system ran. Nothing was rewritten.
2. **Model quality is not portable.** Provider neutrality is a *necessary* condition for portability. It is not *sufficient*. The Agent path stayed reliable on the local model because there's less rope. The Agentic path requires the model to plan, reflect, gate, *and follow through* — and that last step is where smaller models silently fail.
3. **Worst failure modes are silent.** The local-model Agentic run looked good for five of six steps. It correctly identified the root cause, wrote a clean rationale, navigated governance — and then didn't execute. An ops team reading just the summary ("approval granted, confidence 0.95") could plausibly assume the incident was handled. The structured audit log is what catches this: there's no act-phase entry after the gate.
4. **Operational implications.**
   - If you're running on a smaller / open-source / on-prem model, the bounded Agent architecture is a better fit for the parts of your workflow you cannot afford to silently drop. Save the Agentic architecture for cases where you have the strongest model AND a human in the loop for safety.
   - **Always require a verify-phase entry after any HITL approval.** A governance gate that doesn't include a "did the next action actually happen" check is half-built. The Agentic side of this repo could be hardened by adding a watchdog: "if request_human_approval returns approved and no further tool call is observed within N seconds / one more LLM turn, raise an alarm."
   - Layered architecture: keep the bounded Agent as the front door for known incident classes, escalate to Agentic only when the Agent's preconditions don't match — and budget for human follow-up regardless when running on a model class you haven't yet trusted with autonomous execution.

The architecture is necessary but not sufficient. This trace shows both halves of that statement on one page.
