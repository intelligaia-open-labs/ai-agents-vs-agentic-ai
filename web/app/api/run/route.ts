import { NextRequest } from "next/server";
import { runAgent } from "../../../../src/agent/index.js";
import { runAgentic, type ApprovalRequest } from "../../../../src/agentic/index.js";
import { SCENARIOS } from "../../../../src/shared/scenarios.js";
import { createProvider, type ProviderConfig } from "../../../../src/shared/llm.js";
import type { ScenarioId } from "../../../../src/shared/types.js";
import { awaitApproval } from "../../../lib/pending-approvals";
import { sseResponse, type SSEEvent } from "../../../lib/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RunRequest {
  scenarioId: ScenarioId;
  provider: ProviderConfig;
}

export async function POST(req: NextRequest) {
  let body: RunRequest;
  try {
    body = (await req.json()) as RunRequest;
  } catch {
    return Response.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const { scenarioId, provider } = body;
  if (!scenarioId || !SCENARIOS[scenarioId]) {
    return Response.json({ error: "invalid scenarioId" }, { status: 400 });
  }
  if (!provider?.name) {
    return Response.json({ error: "provider.name required" }, { status: 400 });
  }

  const incident = SCENARIOS[scenarioId];

  return sseResponse(async (write) => {
    let llm;
    try {
      llm = createProvider(provider);
    } catch (e) {
      write({
        kind: "error",
        actor: "system",
        message: e instanceof Error ? e.message : String(e),
      });
      return;
    }

    write({ kind: "provider", name: llm.name, model: llm.modelInUse });

    // Run both concurrently — that's the point of the side-by-side UI.
    const agentPromise = runAgent(llm, incident, {
      silent: true,
      onEvent: (entry) => {
        write({ kind: "audit", actor: "AI Agent", entry } as SSEEvent);
      },
    })
      .then((outcome) => write({ kind: "outcome", actor: "AI Agent", outcome }))
      .catch((err) => {
        console.error("[/api/run] AI Agent error:", err);
        write({
          kind: "error",
          actor: "AI Agent",
          message: err instanceof Error ? err.message : String(err),
        });
      });

    const agenticPromise = runAgentic(llm, incident, {
      silent: true,
      onEvent: (entry) => {
        write({ kind: "audit", actor: "Agentic AI", entry } as SSEEvent);
      },
      approvalHandler: async (req: ApprovalRequest) => {
        // Register the pending promise BEFORE emitting the SSE event, so any
        // approve POST that arrives immediately after the client sees the
        // event finds it in the map.
        const decision = awaitApproval(req.tool_use_id);
        write({
          kind: "approval-needed",
          tool_use_id: req.tool_use_id,
          proposed_action: req.proposed_action,
          rationale: req.rationale,
          blast_radius: req.blast_radius,
          confidence: req.confidence,
        });
        return decision;
      },
    })
      .then((outcome) => write({ kind: "outcome", actor: "Agentic AI", outcome }))
      .catch((err) => {
        console.error("[/api/run] Agentic AI error:", err);
        write({
          kind: "error",
          actor: "Agentic AI",
          message: err instanceof Error ? err.message : String(err),
        });
      });

    await Promise.all([agentPromise, agenticPromise]);
  });
}
