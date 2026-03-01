import { AuditLogger } from "../shared/audit.js";
import { executeTool, toolsForActor } from "../shared/tools.js";
import type {
  ChatMessage,
  TextBlock,
  ToolUseBlock,
  ToolResultBlock,
  LLMProvider,
} from "../shared/llm.js";
import type { AuditEntry, Incident, RunOutcome } from "../shared/types.js";

const MAX_ITERATIONS = 6;

const AGENT_SYSTEM_PROMPT = `You are an SRE incident-response automation agent. You execute a fixed runbook. You are bounded by design.

# Runbook (follow strictly, in order)
1. Call get_service_metrics on the affected service to confirm the incident.
2. Call get_recent_deploys for the service over the last 60 minutes.
3. Decide:
   - If a recent deploy exists, call search_service_logs for "ERROR" to confirm the deploy is implicated. If logs correlate, call rollback_deploy with that deploy ID.
   - Otherwise, call page_oncall with a one-line summary.
4. Stop after taking exactly ONE remediation action (rollback_deploy OR page_oncall).

# Hard constraints
- Use only the tools you are given. Do not request other tools.
- Do not investigate beyond the runbook. Do not consider config changes, dependencies, load patterns, or third-party APIs.
- Do not propose remediations the runbook does not list.
- Be terse. One short sentence per step.
- When the incident does not fit the runbook, page on-call. Do not improvise.

# Output style
For each step, state the action you're taking in one short sentence, then call the tool. After your final remediation action, output a single closing sentence and stop.`;

export interface RunAgentOpts {
  silent?: boolean;
  onEvent?: (entry: AuditEntry) => void;
}

export async function runAgent(
  provider: LLMProvider,
  incident: Incident,
  opts: RunAgentOpts = {},
): Promise<RunOutcome> {
  const audit = new AuditLogger("AI Agent", incident.scenarioId, {
    silent: opts.silent,
    onEntry: opts.onEvent,
  });
  const tools = toolsForActor("agent");

  audit.record({
    phase: "ingest",
    summary: `Received alert: ${incident.alertSummary}`,
  });

  const messages: ChatMessage[] = [
    {
      role: "user",
      content: `Incident alert:\n${incident.alertSummary}\n\nAffected service: ${incident.service}\n\nFollow your runbook.`,
    },
  ];

  let llmCalls = 0;
  let toolCalls = 0;
  let resolved = false;
  let resolution = "no action taken";
  let escalated = false;

  for (let iter = 0; iter < MAX_ITERATIONS; iter++) {
    llmCalls += 1;
    const response = await provider.chat({
      systemPrompt: AGENT_SYSTEM_PROMPT,
      messages,
      tools,
      maxTokens: 2048,
    });

    messages.push({ role: "assistant", content: response.content });

    const textBlocks = response.content.filter((b): b is TextBlock => b.type === "text");
    const toolUseBlocks = response.content.filter((b): b is ToolUseBlock => b.type === "tool_use");

    for (const text of textBlocks) {
      const trimmed = text.text.trim();
      if (trimmed) {
        audit.record({ phase: "decide", summary: trimmed });
      }
    }

    if (response.stopReason === "end_turn" || toolUseBlocks.length === 0) {
      break;
    }

    const toolResults: ToolResultBlock[] = [];
    for (const block of toolUseBlocks) {
      toolCalls += 1;
      const result = executeTool(block.name, block.input, {
        scenarioId: incident.scenarioId,
        alreadyResolved: resolved,
        hitlAnswer: null,
      });

      audit.record({
        phase: block.name.startsWith("get_") || block.name.startsWith("search_") ? "investigate" : "act",
        summary: `tool call: ${block.name}`,
        tool: block.name,
        tool_input: block.input,
        tool_output_summary: result.effectSummary,
        blast_radius: result.blastRadius,
      });

      if (block.name === "rollback_deploy" && result.resolvedIncident) {
        resolved = true;
        resolution = "rolled back the implicated deploy; incident resolved";
      } else if (block.name === "rollback_deploy" && !result.resolvedIncident) {
        resolution = "rolled back a deploy, but that was not the root cause";
      } else if (block.name === "page_oncall") {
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

    if (resolved || escalated) {
      const wrap = await provider.chat({
        systemPrompt: AGENT_SYSTEM_PROMPT,
        messages,
        tools,
        maxTokens: 256,
      });
      llmCalls += 1;
      messages.push({ role: "assistant", content: wrap.content });
      const closing = wrap.content.find((b): b is TextBlock => b.type === "text");
      if (closing?.text.trim()) {
        audit.record({
          phase: resolved ? "verify" : "escalate",
          summary: closing.text.trim(),
        });
      }
      break;
    }
  }

  return {
    actor: "AI Agent",
    scenario: incident.scenarioId,
    resolved,
    resolution,
    totalSteps: audit.all().length,
    toolCalls,
    llmCalls,
    hitlInvocations: 0,
    rootCauseIdentified: resolved,
    audit: audit.all(),
  };
}
