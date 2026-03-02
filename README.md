

https://github.com/user-attachments/assets/21a1de49-029a-4971-87cf-abf8e42ba21d



# AI Agents vs Agentic AI — A Working Example

A runnable, side-by-side comparison of two systems handling the **same enterprise incident**. Built to make the architectural difference between "an AI Agent" and "Agentic AI" concrete enough to discuss in a board room — not just a slide deck.

The scenario: an SRE on-call incident-response system. Same alerts, same infrastructure, same toolset where it overlaps. Two very different operating models.

## Watch the walkthrough

[![AI Agents vs Agentic AI — side-by-side](docs/preview.png)](https://www.linkedin.com/pulse/ai-agents-vs-agentic-distinction-many-organizations-still-chandra-ob8bc/)

A 2½-minute explainer pairs this repo with the article it accompanies: **[AI Agents vs Agentic AI: A Distinction Many Organizations Are Still Missing](https://www.linkedin.com/pulse/ai-agents-vs-agentic-distinction-many-organizations-still-chandra-ob8bc/)** (LinkedIn). The 4K master is also published as a release asset on this repo's [Releases](../../releases) page.

---

## The distinction, in 60 seconds

| | **AI Agent** (bounded) | **Agentic AI** (goal-driven) |
|---|---|---|
| **Operating model** | Executes a predefined runbook | Operates toward an outcome |
| **System prompt** | Procedural — "follow these steps in order" | Goal — "restore SLO with smallest, safest change" |
| **When the path diverges from the runbook** | Escalates to a human | Forms a new hypothesis, replans, investigates |
| **Action authority** | Only actions named in the runbook | Any action within governance limits |
| **Governance** | Implicit (limited tool surface) | Explicit (HITL gate on blast radius + confidence) |
| **Verification** | None — runs once, reports, stops | Re-checks metrics after acting; pivots if not recovered |
| **Cost / latency profile** | Low — one short LLM call, one tool action | Higher — reasoning, multiple investigations, possible HITL |
| **Where it shines** | Repeatable, well-understood operations | Novel situations, ambiguity, multi-signal correlation |

The takeaway most enterprises miss: **these are not different points on a capability scale. They are different architectures with different governance requirements.** Picking the wrong one is not just inefficient — it is a risk decision.

---

## What the demo runs

Three incidents are pre-seeded into the mock infrastructure. The Agent sees the *same* mock environment the Agentic system sees — the difference is in their architecture, not their data.

| | What happened | What the Agent does | What the Agentic system does |
|---|---|---|---|
| **A** | A bad code deploy 12 min ago slowed the JSON serializer on api-gateway | Follows runbook → finds deploy → rolls it back. **Resolves.** | Investigates, also finds the deploy, rolls it back. **Resolves.** |
| **B** | A config change reduced `db.pool_size` from 50 to 10 on checkout-svc — connection pool exhausted | Runbook only knows about deploys. No recent deploy → **escalates to on-call.** | Correlates metrics + logs + config changes, identifies the pool exhaustion, proposes a config rollback. Blast radius is medium → **asks human for approval**, then rolls back. **Resolves.** |
| **C** | Third-party `stripe-api` is returning 503s. payments-svc has no fallback enabled | No recent deploy → **escalates to on-call.** | Traces upstream dependencies, finds the degraded third party, proposes enabling the cached fallback circuit. **Asks human for approval**, enables it. **Resolves.** |

**Scenario A** is the case where the bounded Agent is the right answer — cheaper, faster, just as effective. **Scenarios B and C** are where the Agent's architecture quietly fails: the alert symptoms are identical (high p95 latency), but the root cause is outside what the runbook knows to consider.

---

## Architecture

```
                              ┌────────────────────────┐
   INCIDENT ALERT ────────────►   Mock infrastructure   ◄────────────
   (PagerDuty-style)          │  metrics · deploys     │
                              │  config · logs · deps  │
                              └──────┬─────────────────┘
                                     │
              ┌──────────────────────┴──────────────────────┐
              │                                             │
   ┌──────────▼──────────┐                       ┌──────────▼──────────┐
   │      AI AGENT       │                       │     AGENTIC AI      │
   │   (bounded)         │                       │   (goal-driven)     │
   ├─────────────────────┤                       ├─────────────────────┤
   │ Procedural prompt   │                       │ Outcome prompt      │
   │ 5 tools             │                       │ 10 tools incl. HITL │
   │ Fixed runbook:      │                       │ Plan → investigate  │
   │  1. metrics         │                       │  → reflect → decide │
   │  2. deploys         │                       │  → governance gate  │
   │  3. rollback OR     │                       │  → act → verify     │
   │     page on-call    │                       │ Adaptive thinking   │
   │ One LLM call loop   │                       │ Multi-turn loop     │
   │ One action, stop    │                       │ Stops on resolve    │
   └─────────────────────┘                       │   OR escalation     │
                                                 └─────────────────────┘
```

The full audit log of every decision — actor, tool, rationale, confidence, blast radius, HITL outcome — is printed inline as each system runs, and returned as a structured `RunOutcome` object that can be persisted for governance review.

---

## Run it

The demo has **two surfaces**, both running against the same code:

- **CLI** — engineering audience. Side-by-side traces print to your terminal. Run `npm run compare -- B`. Best for self-serve learning and grabbing recorded traces.
- **Web UI** — exec / live-demo audience. Two streaming columns side-by-side, **real Approve/Deny modal** when the governance gate fires. Bring-your-own-key in the browser. See [`web/README.md`](./web/README.md) for setup; in short: `cd web && npm install && npm run dev` opens http://localhost:3000.

> Don't want to run it? Two real recorded traces are checked in:
>
> - **[`traces/sample-output.md`](./traces/sample-output.md)** — all three scenarios on Anthropic `claude-opus-4-7` (cloud, adaptive thinking on the Agentic side). The Agent resolves Scenario A and escalates B and C; the Agentic system resolves all three with HITL approval on B and C.
> - **[`traces/sample-output-local-ollama.md`](./traces/sample-output-local-ollama.md)** — Scenarios A and B on a fully local Ollama instance running `qwen3.6`. Same code, same prompts, only `.env` differs. Demonstrates provider portability — and a real failure mode worth seeing: on Scenario B the local model correctly reasons through the gate, gets human approval, then stalls without executing the action. Useful evidence that architecture is necessary but not sufficient.
>
> LLM output is non-deterministic, so a fresh run will not match either trace verbatim — but the architectural contrast is stable.

```sh
cd ai-agents-vs-agentic-ai
npm install
cp .env.example .env
# add your ANTHROPIC_API_KEY to .env

npm run scenarios              # list the three incidents
npm run compare -- A           # run both systems on scenario A
npm run compare -- B           # the one where the Agent fails
npm run compare:all            # run everything

# Individual runs:
npm run agent -- B             # just the bounded Agent
npm run agentic -- B           # just the goal-driven Agentic system
```

Requires Node 20+. Defaults to Anthropic `claude-opus-4-7` (adaptive thinking on the Agentic side). Both systems read the same mock infrastructure — no real systems are touched.

---

## Providers — Anthropic, OpenAI, or Ollama

This isn't tied to Anthropic. The agent and agentic loops are written against a thin provider interface (`src/shared/llm.ts`); switch by setting `LLM_PROVIDER` in your `.env`. Bring whichever key you already have.

| `LLM_PROVIDER` | Required vars | Default model | Reasoning toggle on the Agentic side |
|---|---|---|---|
| `anthropic` (default) | `ANTHROPIC_API_KEY` | `claude-opus-4-7` | adaptive thinking + `effort: "high"` |
| `openai` | `OPENAI_API_KEY` | `gpt-4o` | `reasoning_effort: "high"` (only if the model is an `o-series` reasoning model — e.g. `OPENAI_MODEL=o4-mini`) |
| `ollama` | — (just run `ollama serve` locally) | `llama3.1` | not natively supported; use a stronger model for the Agentic side, e.g. `OLLAMA_MODEL=llama3.1:70b` or `qwen2.5:14b` |

**Anthropic** (default — no changes from the quickstart above):
```sh
echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env
npm run compare -- B
```

**OpenAI**:
```sh
cat > .env <<EOF
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o
EOF
npm run compare -- B
```

**Ollama** (local — needs a tool-capable model):
```sh
ollama pull llama3.1        # or qwen2.5, mistral-nemo
ollama serve                # in another terminal
cat > .env <<EOF
LLM_PROVIDER=ollama
OLLAMA_MODEL=llama3.1
EOF
npm run compare -- B
```

What's portable and what isn't:
- **Portable across all three**: tool schemas, the runbook system prompt, governance gate, audit log, all three scenarios, the comparison output.
- **Anthropic-only**: adaptive thinking + `effort` (the Agentic side will run without them on OpenAI gpt-4o / Ollama — quality will degrade somewhat on hard reasoning steps but the architectural pattern still demonstrates).
- **Ollama-only caveat**: smaller models (≤7B) often skip tool calling or hallucinate tool names. If the Agent or Agentic side stalls, switch to a stronger model.

### Routing through a gateway or proxy

The provider abstraction only cares about the wire format. Any endpoint that speaks the OpenAI chat-completions API or the Anthropic Messages API can be substituted for the default cloud endpoint via an optional base-URL env var. Useful for self-hosted gateways, on-prem deployments, central proxies that add auth / rate limiting / logging, and OpenAI-compatible third-party aggregators.

| Gateway type | How to point at it |
|---|---|
| **OpenAI-compatible proxy** (LiteLLM, vLLM, custom internal gateway, on-prem deployment) | `LLM_PROVIDER=openai` + `OPENAI_BASE_URL=<gateway-url>` + `OPENAI_API_KEY=<gateway-token>` + `OPENAI_MODEL=<model-the-gateway-serves>` |
| **Anthropic-compatible gateway** (anything exposing `/v1/messages`) | `LLM_PROVIDER=anthropic` + `ANTHROPIC_BASE_URL=<gateway-url>` + `ANTHROPIC_API_KEY=<gateway-token>` + `ANTHROPIC_MODEL=<model-the-gateway-serves>` |
| **Aggregators** — OpenRouter, Together, Groq, Fireworks, Azure OpenAI | `LLM_PROVIDER=openai` + their `OPENAI_BASE_URL` + their `OPENAI_API_KEY` + a model they route |
| **Local Ollama** (no auth, default port) | `LLM_PROVIDER=ollama` is the convenience preset (default `http://localhost:11434/v1`) |

If your gateway speaks both shims (OpenAI and Anthropic), pick whichever provider matches the reasoning capability you want on the Agentic side — Anthropic-shape lets you opt into adaptive thinking, OpenAI-shape lets you opt into o-series `reasoning_effort`.

---

## What to look at in the output

When you run `npm run compare -- B`, here's what to watch for:

**On the Agent side:**
- It calls `get_service_metrics` → `get_recent_deploys` → finds no deploys → calls `page_oncall`.
- ~4 audit steps, ~2 LLM calls, ~3 tool calls.
- It is not broken. It is operating exactly as designed. The design just doesn't fit this incident.

**On the Agentic side:**
- It investigates metrics, deploys, config, logs, dependencies.
- After finding a recent config change to `db.pool_size`, it states a hypothesis and confidence.
- It proposes `rollback_config` and **calls `request_human_approval` first** because blast radius is medium.
- After approval, it acts and then re-checks metrics to verify recovery.
- ~12–18 audit steps, more LLM calls, one HITL gate.

The audit trail is the deliverable. Every decision is logged with rationale, confidence, blast radius, and human approval outcome. This is what governance, compliance, and risk teams will ask for — and it should not be an afterthought.

---

## How this maps to the broader architecture conversation

The demo deliberately operationalizes several themes that often stay abstract:

| Theme | Where to see it in the code |
|---|---|
| Bounded execution vs goal-orientation | `src/agent/index.ts` system prompt vs `src/agentic/index.ts` system prompt |
| Reasoning across signals | The Agentic system has access to `get_recent_config_changes` and `get_dependency_status`; the Agent does not |
| Governance / human-in-the-loop | `request_human_approval` tool + blast-radius policy in the Agentic prompt |
| Recovery / verification | The Agentic loop re-checks metrics after acting; the Agent stops after one action |
| Auditability | `src/shared/audit.ts` — every decision recorded with rationale, confidence, HITL outcome |
| Operational boundaries | The two systems share the same tool execution layer; what differs is which tools each is allowed to call |

---

## What this example is NOT

- Not a production system. The infrastructure is mocked. Use this to build intuition, not to deploy.
- Not a claim that Agentic > Agent. Scenario A is the case where an Agent is the correct choice — simpler, cheaper, faster. The point is matching architecture to problem.
- Not a benchmark. LLM behavior is non-deterministic; step counts and reasoning quality will vary run to run.

---

## File layout

```
ai-agents-vs-agentic-ai/
├── README.md
├── package.json                # CLI dependencies
├── tsconfig.json
├── .env.example
├── src/                        # shared code: CLI + web both run against this
│   ├── cli.ts                  # CLI entry point
│   ├── agent/index.ts          # Bounded AI Agent
│   ├── agentic/index.ts        # Goal-driven Agentic AI
│   └── shared/
│       ├── types.ts            # Domain types
│       ├── tools.ts            # Mock infrastructure + tool schemas
│       ├── scenarios.ts        # The three incidents
│       ├── audit.ts            # Structured decision log (with onEntry callback)
│       └── llm.ts              # Provider abstraction (Anthropic / OpenAI / Ollama)
└── web/                        # Next.js UI — BYOK, streaming side-by-side, real HITL modal
    ├── app/
    │   ├── page.tsx
    │   └── api/{run,approve}/  # SSE stream + HITL resolve
    ├── components/             # ControlBar, AuditColumn, ApprovalModal
    └── lib/                    # in-memory pending-approval map + SSE helper
```
