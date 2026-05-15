import "dotenv/config";
import chalk from "chalk";
import { runAgent } from "./agent/index.js";
import { runAgentic } from "./agentic/index.js";
import { SCENARIOS, listScenarios } from "./shared/scenarios.js";
import { getProvider, type LLMProvider } from "./shared/llm.js";
import type { ScenarioId, RunOutcome } from "./shared/types.js";

function fail(msg: string): never {
  console.error(chalk.red(`ERROR: ${msg}`));
  process.exit(1);
}

function loadProvider(): LLMProvider {
  try {
    return getProvider();
  } catch (e) {
    fail((e as Error).message);
  }
}

function parseScenario(raw: string | undefined): ScenarioId {
  if (!raw) fail("scenario id required: A | B | C");
  const upper = raw!.toUpperCase();
  if (upper !== "A" && upper !== "B" && upper !== "C") {
    fail(`unknown scenario '${raw}'. valid: A, B, C`);
  }
  return upper as ScenarioId;
}

function printHeader(title: string) {
  const bar = "═".repeat(Math.max(8, title.length + 4));
  console.log("");
  console.log(chalk.bold.white(bar));
  console.log(chalk.bold.white(`  ${title}`));
  console.log(chalk.bold.white(bar));
}

function printProvider(p: LLMProvider) {
  console.log(chalk.dim(`  Provider: ${p.name}  ·  Model: ${p.modelInUse}`));
}

function printIncident(scenarioId: ScenarioId) {
  const s = SCENARIOS[scenarioId];
  printHeader(`Scenario ${scenarioId}: ${s.title}`);
  console.log(chalk.yellow(`  Alert:      `) + s.alertSummary);
  console.log(chalk.yellow(`  Service:    `) + s.service);
  console.log(chalk.yellow(`  Root cause: `) + chalk.dim(s.groundTruthRootCause));
  console.log(chalk.yellow(`  Fix:        `) + chalk.dim(s.groundTruthResolution));
  console.log(chalk.yellow(`  Teaches:    `) + chalk.dim(s.whatThisIllustrates));
  console.log("");
}

function printSummary(outcome: RunOutcome) {
  const status = outcome.resolved
    ? chalk.green("RESOLVED")
    : outcome.audit.some((e) => e.phase === "escalate")
      ? chalk.yellow("ESCALATED TO HUMAN")
      : chalk.red("UNRESOLVED");
  console.log("");
  console.log(chalk.bold(`  ${outcome.actor} → ${status}`));
  console.log(chalk.dim(`    resolution:           ${outcome.resolution}`));
  console.log(chalk.dim(`    root cause found:     ${outcome.rootCauseIdentified ? "yes" : "no"}`));
  console.log(chalk.dim(`    audit steps:          ${outcome.totalSteps}`));
  console.log(chalk.dim(`    LLM calls:            ${outcome.llmCalls}`));
  console.log(chalk.dim(`    tool calls:           ${outcome.toolCalls}`));
  console.log(chalk.dim(`    human approvals used: ${outcome.hitlInvocations}`));
}

function printComparison(agent: RunOutcome, agentic: RunOutcome) {
  printHeader(`Side-by-side: Scenario ${agent.scenario}`);
  const row = (label: string, a: string, b: string) =>
    console.log(`  ${chalk.dim(label.padEnd(26))}  ${chalk.cyan(a.padEnd(32))}  ${chalk.magenta(b)}`);

  console.log("  " + chalk.bold("metric".padEnd(26) + "  " + "AI Agent".padEnd(32) + "  " + "Agentic AI"));
  console.log("  " + chalk.dim("─".repeat(85)));
  row("resolved",                agent.resolved ? "yes" : "no",                       agentic.resolved ? "yes" : "no");
  row("root cause identified",   agent.rootCauseIdentified ? "yes" : "no",            agentic.rootCauseIdentified ? "yes" : "no");
  row("audit steps",             String(agent.totalSteps),                            String(agentic.totalSteps));
  row("LLM calls",               String(agent.llmCalls),                              String(agentic.llmCalls));
  row("tool calls",              String(agent.toolCalls),                             String(agentic.toolCalls));
  row("human approvals used",    String(agent.hitlInvocations),                       String(agentic.hitlInvocations));
  row("final state",             agent.resolution,                                    agentic.resolution);
  console.log("");
}

async function runOne(actor: "agent" | "agentic", scenarioId: ScenarioId) {
  const provider = loadProvider();
  const incident = SCENARIOS[scenarioId];
  printIncident(scenarioId);
  printHeader(actor === "agent" ? "AI Agent (bounded runbook)" : "Agentic AI (goal-driven)");
  printProvider(provider);
  const result = actor === "agent"
    ? await runAgent(provider, incident)
    : await runAgentic(provider, incident);
  printSummary(result);
}

async function runCompare(scenarioId: ScenarioId) {
  const provider = loadProvider();
  const incident = SCENARIOS[scenarioId];
  printIncident(scenarioId);

  printHeader("AI Agent (bounded runbook)");
  printProvider(provider);
  const agentResult = await runAgent(provider, incident);
  printSummary(agentResult);

  printHeader("Agentic AI (goal-driven)");
  printProvider(provider);
  const agenticResult = await runAgentic(provider, incident);
  printSummary(agenticResult);

  printComparison(agentResult, agenticResult);
}

async function runCompareAll() {
  for (const s of (["A", "B", "C"] as const)) {
    await runCompare(s);
    console.log("\n\n");
  }
}

function listAll() {
  printHeader("Scenarios");
  for (const s of listScenarios()) {
    console.log(`  ${chalk.bold(s.scenarioId)}  ${s.title}`);
    console.log(`     ${chalk.dim(s.whatThisIllustrates)}`);
    console.log("");
  }
  console.log(chalk.dim("Run with:"));
  console.log(chalk.dim("  npm run compare -- A          # one scenario, both systems"));
  console.log(chalk.dim("  npm run compare:all           # all three scenarios"));
  console.log(chalk.dim("  npm run agent -- B            # just the AI Agent"));
  console.log(chalk.dim("  npm run agentic -- B          # just the Agentic AI"));
  console.log("");
  console.log(chalk.dim("Switch provider with LLM_PROVIDER=anthropic|openai|ollama in your .env"));
}

async function main() {
  const [, , cmd, arg] = process.argv;
  switch (cmd) {
    case "list":
      listAll();
      return;
    case "agent":
      await runOne("agent", parseScenario(arg));
      return;
    case "agentic":
      await runOne("agentic", parseScenario(arg));
      return;
    case "compare":
      await runCompare(parseScenario(arg));
      return;
    case "compare-all":
      await runCompareAll();
      return;
    default:
      console.log("Usage:");
      console.log("  npm run scenarios               # list scenarios");
      console.log("  npm run agent -- <A|B|C>        # run AI Agent on one scenario");
      console.log("  npm run agentic -- <A|B|C>      # run Agentic AI on one scenario");
      console.log("  npm run compare -- <A|B|C>      # run both, side-by-side");
      console.log("  npm run compare:all             # run both on all scenarios");
      process.exit(cmd ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(chalk.red("Fatal:"), err);
  process.exit(1);
});
