// `agentry sync`: make every present agent (Copilot, OpenCode) match Claude's user items, which is
// agents-reconcile.ts with scope "all": share what is new, refresh what changed in Claude, unshare what is gone, and
// leave alone what is not agentry's (other, setup, changed). Refusals are notes; only a failed write exits 1.
// Every write is the engine's own fix-engine run (marked origin "reconcile"), so a refresh is two backup sets.
// --json prints { version: 1, dryRun, ok, exitCode, targets: [{ target, items, output, errors }] } and nothing else on
// stdout; each item is { kind, name, drift?, action } with action share | unshare | refresh | leave | skipped | failed.
// Exit codes: 0 done, previewed, declined or nothing to do; 1 a write failed; 2 usage.

import {
  createReconcile,
  previewLines,
  type ReconcileAgent,
  type ReconcilePlan,
} from "./agents-reconcile.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import type { FixOptions } from "./types.js";

const { sync } = messages();
const text = sync.cli;

export interface SyncCommandArgs {
  dryRun?: boolean;
  json?: boolean;
  /** The folder the engines run for (their fix-engine cwd); default process.cwd(). */
  path?: string;
  yes?: boolean;
}

type Action = "share" | "unshare" | "refresh" | "leave" | "skipped" | "failed";

interface TargetReport {
  errors: string[];
  items: { action: Action; drift?: string; kind: string; name: string }[];
  output: string[];
  target: ReconcileAgent;
}

const reportsOf = (plan: ReconcilePlan): TargetReport[] =>
  plan.agents.map(({ agent, steps, notes }) => ({
    target: agent,
    output: [],
    errors: [],
    items: [
      ...steps.map((step) => ({
        kind: step.kind,
        name: step.name,
        ...(step.drift !== undefined && { drift: step.drift }),
        action: step.action,
      })),
      ...notes.map((note) => ({
        kind: note.kind,
        name: note.name,
        ...(note.drift !== undefined && { drift: note.drift }),
        action:
          note.reason === "left" ? ("leave" as const) : ("skipped" as const),
      })),
    ],
  }));

export const createSyncCommand = (paths: Paths, options: FixOptions = {}) => {
  const run = async ({
    dryRun,
    yes,
    json,
    path,
  }: SyncCommandArgs = {}): Promise<number> => {
    const say = options.out ?? console.log;
    const complain = options.err ?? console.error;
    if (yes && dryRun) {
      complain(text.yesAndDryRun);
      return 2;
    }
    if (json && !(yes || dryRun)) {
      complain(text.jsonNeedsYes);
      return 2;
    }
    // In --json mode stdout carries only the report: agent output goes into it, the rest to stderr.
    const engine = createReconcile(paths, {
      ...options,
      ...(path !== undefined && { path }),
      out: json ? (line) => complain(String(line)) : say,
      err: complain,
    });
    const plan = await engine.plan({ scope: "all" });
    const reports = reportsOf(plan);
    const total = plan.agents.reduce(
      (sum, entry) => sum + entry.steps.length,
      0
    );
    if (!json) {
      for (const line of previewLines(plan)) {
        say(line);
      }
    }
    const finish = (exitCode: number, dryRunNow: boolean): number => {
      if (json) {
        console.log(
          JSON.stringify(
            {
              version: 1,
              dryRun: dryRunNow,
              ok: exitCode === 0,
              exitCode,
              targets: reports,
            },
            null,
            2
          )
        );
      }
      return exitCode;
    };
    if (total === 0) {
      if (!json) {
        say(text.nothing);
      }
      return finish(0, Boolean(dryRun));
    }
    if (dryRun) {
      return finish(0, true);
    }

    let done = 0;
    let ran = 0;
    const code = await engine.apply(plan, {
      yes: Boolean(yes),
      sink: (agent) => {
        const report = reports.find((entry) => entry.target === agent);
        return json && report
          ? {
              out: (line) => report.output.push(String(line)),
              err: (line) => report.errors.push(String(line)),
            }
          : { out: say, err: complain };
      },
      onStep: (step, stepCode) => {
        ran += 1;
        if (stepCode === 0) {
          done += 1;
          return;
        }
        const entry = reports
          .find((report) => report.target === step.agent)
          ?.items.find(
            (item) => item.kind === step.kind && item.name === step.name
          );
        if (entry) {
          entry.action = "failed";
        }
      },
    });
    if (ran === 0) {
      return finish(code, true); // asked to re-run, or declined: nothing was written
    }
    if (!json) {
      say(text.done(done));
    }
    return finish(code, false);
  };

  return { run };
};
