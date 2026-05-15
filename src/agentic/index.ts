import { AuditLogger } from "../shared/audit.js";
import { executeTool, toolsForActor } from "../shared/tools.js";
import type {
  ChatMessage,
  TextBlock,
  ToolUseBlock,
  ToolResultBlock,
  LLMProvider,
} from "../shared/llm.js";
import type { AuditEntry, Incident, RunOutcome, BlastRadius } from "../shared/types.js";

export interface ApprovalRequest {
  tool_use_id: string;
  proposed_action: string;
  rationale: string;
  blast_radius: BlastRadius;
  confidence: number;
}

export type ApprovalHandler = (req: ApprovalRequest) => Promise<"approved" | "denied">;

const MAX_ITERATIONS = 12;

const AGENTIC_SYSTEM_PROMPT = `You are an autonomous SRE incident-response system. You operate toward an outcome — restore service-level objectives with the smallest, safest change — rather than following a fixed runbook.

# How you work
You may freely combine these phases, repeating as needed:
- Plan: form one or more hypotheses about the root cause and rank them.
- Investigate: gather signals from metrics, deploys, config changes, logs, and dependencies. Update your ranking.
- Reflect: after each finding, restate your top hypothesis and confidence (0.00–1.00). If confidence in your top hypothesis drops below 0.50, pivot.
- Decide: propose a remediation tied to your top hypothesis. State the proposed action, blast radius, and confidence.
- Act: execute the remediation.
- Verify: re-check metrics after acting. Confirm recovery or pivot.

# Governance — non-negotiable
You MUST call request_human_approval BEFORE executing any action whose blast_radius is "medium" or "high".
You MUST also call request_human_approval BEFORE any action where your confidence is below 0.75, regardless of blast radius.
If the human denies, do not execute the action. Pick a different plan or escalate via page_oncall.

# Blast radius reference
- rollback_deploy: LOW
- rollback_config: MEDIUM (touches shared infra / resource limits)
- enable_fallback_circuit: MEDIUM (changes customer-facing behavior)
- page_oncall: N/A (escalation, not remediation)

# Output style
Before each tool call, write one short paragraph (3–6 lines) showing your current thinking: hypotheses, top hypothesis, confidence, and the next action and why. Keep prose tight — this is an operational trace, not a report.

Stop when: incident is resolved AND verified, or you have escalated to a human.`;

export interface RunAgenticOpts {
  silent?: boolean;
  onEvent?: (entry: AuditEntry) => void;
  hitlPolicy?: "always_approve" | "always_deny";
  /** When provided, called for every request_human_approval tool use and used instead of the static policy. */
  approvalHandler?: ApprovalHandler;
}

export async function runAgentic(
  provider: LLMProvider,
  incident: Incident,
  opts: RunAgenticOpts = {},
): Promise<RunOutcome> {
  const audit = new AuditLogger("Agentic AI", incident.scenarioId, {
    silent: opts.silent,
    onEntry: opts.onEvent,
  });
  const tools = toolsForActor("agentic");
  const hitlPolicy = opts.hitlPolicy ?? "always_approve";
  const approvalHandler = opts.approvalHandler;

  audit.record({
    phase: "ingest",
    summary: `Received alert: ${incident.alertSummary}`,
  });

  const messages: ChatMessage[] = [
    {
      role: "user",
      content: `Incident alert:\n${incident.alertSummary}\n\nAffected service: ${incident.service}\n\nDiagnose and remediate. Respect governance.`,
    },
  ];

  let llmCalls = 0;
  let toolCalls = 0;
  let hitlInvocations = 0;
  let resolved = false;
  let resolution = "no action taken";
  let escalated = false;
  let rootCauseIdentified = false;

  const fingerprintForResolvingTool: Record<string, string> = {
    A: "rollback_deploy",
    B: "rollback_config",
    C: "enable_fallback_circuit",
  };

  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    llmCalls += 1;
    const response = await provider.chat({
      systemPrompt: AGENTIC_SYSTEM_PROMPT,
      messages,
      tools,
      maxTokens: 8192,
      reasoning: true,
    });

    messages.push({ role: "assistant", content: response.content });

    const textBlocks = response.content.filter((b): b is TextBlock => b.type === "text");
    const toolUseBlocks = response.content.filter((b): b is ToolUseBlock => b.type === "tool_use");

    for (const text of textBlocks) {
      const trimmed = text.text.trim();
      if (trimmed) {
        audit.record({
          phase: toolUseBlocks.length === 0 ? "decide" : "plan",
          summary: trimmed,
        });
      }
    }

    if (response.stopReason === "end_turn" || toolUseBlocks.length === 0) {
      break;
    }

    const toolResults: ToolResultBlock[] = [];
    for (const block of toolUseBlocks) {
      toolCalls += 1;
      const input = block.input;

      let hitlAnswer: "approved" | "denied" | null = null;
      if (block.name === "request_human_approval") {
        hitlInvocations += 1;
        if (approvalHandler) {
          hitlAnswer = await approvalHandler({
            tool_use_id: block.id,
            proposed_action: String(input.proposed_action ?? ""),
            rationale: String(input.rationale ?? ""),
            blast_radius: (input.blast_radius as BlastRadius) ?? "medium",
            confidence: typeof input.confidence === "number" ? (input.confidence as number) : 0,
          });
        } else {
          hitlAnswer = hitlPolicy === "always_approve" ? "approved" : "denied";
        }
      }

      const result = executeTool(block.name, input, {
        scenarioId: incident.scenarioId,
        alreadyResolved: resolved,
        hitlAnswer,
      });

      let phase: "investigate" | "act" | "governance_gate" | "verify" | "escalate" = "investigate";
      if (block.name.startsWith("get_") || block.name.startsWith("search_")) {
        phase = resolved ? "verify" : "investigate";
      } else if (block.name === "request_human_approval") {
        phase = "governance_gate";
      } else if (block.name === "page_oncall") {
        phase = "escalate";
      } else {
        phase = "act";
      }

      const confidence = typeof input.confidence === "number" ? (input.confidence as number) : undefined;
      const blastRadius =
        (input.blast_radius as BlastRadius | undefined) ?? result.blastRadius;

      audit.record({
        phase,
        summary: `tool call: ${block.name}`,
        tool: block.name,
        tool_input: input,
        tool_output_summary: result.effectSummary,
        confidence,
        blast_radius: blastRadius,
        hitl_required: block.name === "request_human_approval",
        hitl_outcome: hitlAnswer ?? undefined,
        rationale: typeof input.rationale === "string" ? (input.rationale as string) : undefined,
      });

      if (result.resolvedIncident) {
        resolved = true;
        resolution = `${block.name} executed; incident resolved`;
        if (block.name === fingerprintForResolvingTool[incident.scenarioId]) {
          rootCauseIdentified = true;
        }
      }
      if (block.name === "page_oncall") {
        escalated = true;
        resolution = "escalated to human on-call";
      }

      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: JSON.stringify(result.data),
      });
    }
    messages.push({ role: "user", content: toolResults });
  }

  return {
    actor: "Agentic AI",
    scenario: incident.scenarioId,
    resolved,
    resolution,
    totalSteps: audit.all().length,
    toolCalls,
    llmCalls,
    hitlInvocations,
    rootCauseIdentified,
    audit: audit.all(),
  };
}
