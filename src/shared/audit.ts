import chalk from "chalk";
import type { AuditEntry, ScenarioId } from "./types.js";

export class AuditLogger {
  private entries: AuditEntry[] = [];
  private step = 0;
  private silent: boolean;
  private onEntry?: (entry: AuditEntry) => void;

  constructor(
    private actor: "AI Agent" | "Agentic AI",
    private scenario: ScenarioId,
    opts: { silent?: boolean; onEntry?: (entry: AuditEntry) => void } = {},
  ) {
    this.silent = opts.silent ?? false;
    this.onEntry = opts.onEntry;
  }

  record(entry: Omit<AuditEntry, "ts" | "step" | "actor" | "scenario">): AuditEntry {
    this.step += 1;
    const full: AuditEntry = {
      ts: new Date().toISOString(),
      actor: this.actor,
      scenario: this.scenario,
      step: this.step,
      ...entry,
    };
    this.entries.push(full);
    if (!this.silent) this.print(full);
    if (this.onEntry) this.onEntry(full);
    return full;
  }

  all(): AuditEntry[] {
    return this.entries;
  }

  private print(e: AuditEntry) {
    const color = this.actor === "AI Agent" ? chalk.cyan : chalk.magenta;
    const tag = color.bold(`[${this.actor}]`);
    const phaseTag = chalk.dim(`(${e.phase})`);
    const stepTag = chalk.gray(`step ${e.step}`);
    let line = `${tag} ${stepTag} ${phaseTag} ${e.summary}`;

    if (e.tool) {
      line += chalk.dim(`  · tool=${e.tool}`);
    }
    if (typeof e.confidence === "number") {
      const c = e.confidence;
      const conf = c >= 0.75 ? chalk.green(`confidence=${c.toFixed(2)}`) : c >= 0.5 ? chalk.yellow(`confidence=${c.toFixed(2)}`) : chalk.red(`confidence=${c.toFixed(2)}`);
      line += chalk.dim(`  · `) + conf;
    }
    if (e.blast_radius) {
      const br = e.blast_radius;
      const tag = br === "high" ? chalk.red(`blast=${br}`) : br === "medium" ? chalk.yellow(`blast=${br}`) : chalk.green(`blast=${br}`);
      line += chalk.dim(`  · `) + tag;
    }
    if (e.hitl_required) {
      line += "  " + chalk.bgYellow.black(" HITL ");
      if (e.hitl_outcome) {
        line += "  " + (e.hitl_outcome === "approved" ? chalk.green(`→ ${e.hitl_outcome}`) : chalk.red(`→ ${e.hitl_outcome}`));
      }
    }
    console.log(line);
    if (e.rationale) {
      console.log(chalk.dim(`         rationale: ${e.rationale}`));
    }
    if (e.tool_output_summary) {
      console.log(chalk.dim(`         → ${e.tool_output_summary}`));
    }
  }
}
