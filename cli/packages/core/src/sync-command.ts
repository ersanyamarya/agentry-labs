// `agentry sync`: refresh or remove the shares agentry already made for Copilot and OpenCode, from the drift lists in
// share-drift.ts. It never shares anything new. Two branches over the existing engines (createCopilotShare,
// createOpenCodeShare), no Target seam. Every write is the engine's own fix-engine run (backup set, `agentry fix --undo`),
// so an outdated item is two backup sets: the unshare, then the share.
//   gone      -> that target's unshare (a `why` means the engine cannot do it: print it, count a failure)
//   outdated  -> unshare then share (a `why` means the same)
//   changed   -> print its why and leave it alone (not a failure)
// An unshare of a copy that vanished between the read and the run exits 0 and leaves the store record, so the item stays
// `gone` next run (harmless, not worked around).
// Previews and --json output come from the engines (secrets already masked by the fix engine); the lines added here
// carry names, kinds and why-not texts only.
// Exit codes: 0 done, previewed, declined or nothing to do; 1 a refusal, a failure or a named target that is missing; 2 usage.

import { existsSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { createCopilotShare } from "./copilot-share.js";
import { messages } from "./messages.js";
import {
  createOpenCodeShare,
  type OpenCodeShareKind,
} from "./opencode-share.js";
import type { Paths } from "./paths.js";
import { copilotDrift, type DriftItem, opencodeDrift } from "./share-drift.js";
import type { FixOptions } from "./types.js";

const { sync, copilot, opencode } = messages();
const text = sync.cli;

export type SyncTarget = "copilot" | "opencode";
const ALL: SyncTarget[] = ["copilot", "opencode"];

export interface SyncCommandArgs {
  dryRun?: boolean;
  json?: boolean;
  /** The folder the engines run for (their fix-engine cwd); default process.cwd(). */
  path?: string;
  /** Default: every target that is present. A named target that is missing exits 1. */
  to?: SyncTarget[];
  yes?: boolean;
}

type Action = "none" | "unshare" | "refresh" | "leave" | "blocked" | "failed";

interface Step {
  action: "unshare" | "refresh";
  item: DriftItem;
}

interface TargetReport {
  errors: string[];
  items: { action: Action; drift: string; kind: string; name: string }[];
  output: string[];
  target: SyncTarget;
}

const defaultConfirm = async (question: string): Promise<boolean> => {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return /^y(es)?$/i.test((await prompt.question(question)).trim());
  } finally {
    prompt.close();
  }
};

export const createSyncCommand = (paths: Paths, options: FixOptions = {}) => {
  const tilde = (path: string): string =>
    paths.home && path.startsWith(`${paths.home}/`)
      ? `~${path.slice(paths.home.length)}`
      : path;

  const run = async ({
    to,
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
    const named = to !== undefined && to.length > 0;
    const targets = named ? [...new Set(to)] : ALL;
    let failed = false;
    const reports: TargetReport[] = [];

    // Where one target's lines go: the report in --json mode, else the terminal.
    const sink = (report: TargetReport) => {
      const out = (line: unknown) =>
        json ? report.output.push(String(line)) : say(String(line));
      const err = (line: unknown) =>
        json ? report.errors.push(String(line)) : complain(String(line));
      return { out, err };
    };
    const engines = (target: SyncTarget, report: TargetReport) => {
      const { out, err } = sink(report);
      const engineOptions = { ...options, out, err };
      if (target === "copilot") {
        const engine = createCopilotShare(paths, engineOptions);
        return {
          share: (item: DriftItem, args: object) =>
            engine.share({
              kind: item.kind,
              name: item.name,
              path,
              ...args,
            }),
          unshare: (item: DriftItem, args: object) =>
            engine.unshare({
              kind: item.kind,
              name: item.name,
              path,
              ...args,
            }),
        };
      }
      const engine = createOpenCodeShare(paths, engineOptions);
      const kind = (item: DriftItem) => item.kind as OpenCodeShareKind;
      return {
        share: (item: DriftItem, args: object) =>
          engine.share({ kind: kind(item), name: item.name, path, ...args }),
        unshare: (item: DriftItem, args: object) =>
          engine.unshare({ kind: kind(item), name: item.name, path, ...args }),
      };
    };

    // ---- plan and preview ----
    const plans: {
      report: TargetReport;
      steps: Step[];
      target: SyncTarget;
    }[] = [];
    for (const target of targets) {
      const report: TargetReport = {
        target,
        items: [],
        output: [],
        errors: [],
      };
      reports.push(report);
      const { out, err } = sink(report);
      const dir = target === "copilot" ? paths.copilotDir : paths.opencodeDir;
      if (!existsSync(dir)) {
        if (named) {
          err(
            target === "copilot"
              ? copilot.noCopilot(tilde(dir))
              : opencode.cli.noOpenCode(tilde(dir))
          );
          failed = true;
        }
        continue;
      }
      const list =
        target === "copilot" ? copilotDrift(paths) : opencodeDrift(paths);
      const engine = engines(target, report);
      const steps: Step[] = [];
      let header = false;
      const line = (print: (text: string) => void, value: string) => {
        if (!header) {
          out(text.header(target === "copilot" ? "Copilot" : "OpenCode"));
          header = true;
        }
        print(value);
      };
      for (const item of list) {
        const entry = {
          kind: item.kind,
          name: item.name,
          drift: item.drift,
          action: "none" as Action,
        };
        report.items.push(entry);
        if (item.drift === "ok") {
          continue;
        }
        if (item.drift === "changed") {
          entry.action = "leave";
          line(
            out,
            text.leftAlone(item.kind, item.name, item.why ?? sync.drift.changed)
          );
          continue;
        }
        if (item.why !== undefined) {
          entry.action = "blocked";
          failed = true;
          line(err, text.cannotAct(item.kind, item.name, item.why));
          continue;
        }
        const action = item.drift === "gone" ? "unshare" : "refresh";
        line(
          out,
          (action === "unshare" ? text.removeStep : text.refreshStep)(
            item.kind,
            item.name
          )
        );
        const code = await engine.unshare(item, { dryRun: true });
        if (code === 0) {
          entry.action = action;
          steps.push({ item, action });
        } else {
          entry.action = "failed";
          failed = true;
          line(err, text.failedStep(item.kind, item.name));
        }
      }
      plans.push({ target, report, steps });
    }

    const total = plans.reduce((sum, plan) => sum + plan.steps.length, 0);
    const finish = (code: number, dryRunNow: boolean): number => {
      if (json) {
        console.log(
          JSON.stringify(
            {
              version: 1,
              dryRun: dryRunNow,
              ok: code === 0,
              exitCode: code,
              targets: reports,
            },
            null,
            2
          )
        );
      }
      return code;
    };
    const exit = failed ? 1 : 0;
    if (total === 0) {
      if (!(failed || json)) {
        say(text.nothing);
      }
      return finish(exit, Boolean(dryRun));
    }
    if (dryRun) {
      return finish(exit, true);
    }
    if (!yes) {
      const isTTY =
        options.isTTY ??
        (() => Boolean(process.stdin.isTTY && process.stdout.isTTY));
      if (!isTTY()) {
        say(text.rerun);
        return finish(exit, true);
      }
      if (!(await (options.confirm ?? defaultConfirm)(text.confirm(total)))) {
        say(text.declined);
        return finish(exit, true);
      }
    }

    // ---- apply ----
    let done = 0;
    for (const { target, report, steps } of plans) {
      const engine = engines(target, report);
      for (const { item, action } of steps) {
        let code = await engine.unshare(item, { yes: true });
        if (code === 0 && action === "refresh") {
          code = await engine.share(item, { yes: true });
        }
        if (code === 0) {
          done += 1;
        } else {
          failed = true;
          const entry = report.items.find(
            (found) => found.kind === item.kind && found.name === item.name
          );
          if (entry) {
            entry.action = "failed";
          }
          sink(report).err(text.failedStep(item.kind, item.name));
        }
      }
    }
    if (!json) {
      say(text.done(done));
    }
    return finish(failed ? 1 : 0, false);
  };

  return { run };
};
