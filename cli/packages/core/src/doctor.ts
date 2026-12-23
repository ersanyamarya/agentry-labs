// `agentry doctor`: runs the rules in src/lib/doctor-rules.ts over what the inventory readers find and reports findings
// `{ id, severity, message, file, line?, fix? }`. Read-only: `fix` is advice, never applied here. Exit code 1 only on errors.

import { execFileSync } from "node:child_process";
import {
  accessSync,
  constants,
  existsSync,
  readFileSync,
  statSync,
} from "node:fs";
import { delimiter, join, resolve } from "node:path";
import {
  type DoctorContext,
  rules as defaultRules,
  type Rule,
} from "./doctor-rules.js";
import { settingsLayers, uniqueErrors } from "./inventory/common.js";
import { createCopilotReader } from "./inventory/copilot.js";
import { createHooksReader } from "./inventory/hooks.js";
import { createMcpReader } from "./inventory/mcp.js";
import { createOpenCodeReader } from "./inventory/opencode.js";
import { createPluginsReader } from "./inventory/plugins.js";
import { createSkillsReader } from "./inventory/skills.js";
import { createMcpCostStore } from "./mcp-cost-store.js";
import type { Paths } from "./paths.js";
import { defaultRenames } from "./renames.js";
import type { Finding, ReadError, Severity } from "./types.js";
import { withUsage } from "./usage-match.js";
import { createUsageStore } from "./usage-store.js";

const SEVERITIES: Severity[] = ["error", "warning", "info"];

/** The `agentry doctor --json` document. */
export interface DoctorReport {
  errors: ReadError[];
  findings: Finding[];
  project: { cwd: string; root: string };
  summary: Record<Severity, number>;
  version: 1;
}

export interface DoctorOptions {
  env?: NodeJS.ProcessEnv;
  err?: (text: string) => void;
  launchctlGetenv?: (name: string) => string;
  out?: (text: string) => void;
  platform?: NodeJS.Platform;
  renames?: Record<string, string>;
  rules?: Rule[];
}

// Only whether the variable is set matters; the value is never read into output.
export const defaultLaunchctlGetenv = (name: string): string => {
  try {
    return execFileSync("launchctl", ["getenv", name], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
};

export const createDoctor = (
  paths: Paths,
  {
    out = console.log,
    err = console.error,
    platform = process.platform,
    env = process.env,
    rules = defaultRules,
    renames = defaultRenames(),
    launchctlGetenv = defaultLaunchctlGetenv,
  }: DoctorOptions = {}
) => {
  const skillsReader = createSkillsReader(paths);
  const mcpReader = createMcpReader(paths, { platform });
  const hooksReader = createHooksReader(paths);
  const pluginsReader = createPluginsReader(paths);
  const copilotReader = createCopilotReader(paths);
  const opencodeReader = createOpenCodeReader(paths);

  const executable = (file: string): boolean => {
    try {
      accessSync(file, constants.X_OK);
      return statSync(file).isFile();
    } catch {
      return false;
    }
  };
  const which = (command: string): boolean => {
    const expanded = command.replace(/^~(?=\/|$)/, paths.home);
    if (expanded.includes("/")) {
      return executable(expanded);
    }
    return (env.PATH ?? "")
      .split(delimiter)
      .some((dir) => dir && executable(join(dir, expanded)));
  };

  // The (skip+1)th line (1-based) of `file` that contains `needle`; best effort, undefined when not found.
  const lineCache = new Map<string, string[]>();
  const line = (file: string, needle: string, skip = 0): number | undefined => {
    if (!lineCache.has(file)) {
      try {
        lineCache.set(file, readFileSync(file, "utf8").split("\n"));
      } catch {
        lineCache.set(file, []);
      }
    }
    const lines = lineCache.get(file) as string[];
    let index = -1;
    for (let seen = 0; seen <= skip; seen += 1) {
      index = lines.findIndex(
        // biome-ignore lint/suspicious/noLoopFunc: the callback runs immediately and does not outlive the iteration
        (text, at) => at > index && text.includes(needle)
      );
      if (index === -1) {
        return undefined;
      }
    }
    return index + 1;
  };

  const collect = (cwd: string = process.cwd()): DoctorReport => {
    const start = resolve(cwd);
    const readErrors: ReadError[] = [];
    const skills = skillsReader.read({ cwd: start });
    const mcp = mcpReader.read({ cwd: start });
    const hookResult = hooksReader.read({ cwd: start });
    const pluginResult = pluginsReader.read({ cwd: start });
    const copilot = copilotReader.read({ cwd: start });
    const opencode = opencodeReader.read({ cwd: start });
    const layers = settingsLayers(paths, start, readErrors);
    const project = { cwd: start, root: paths.projectRoot(start) };
    const costFor = createMcpCostStore(paths).load();
    const used = withUsage(
      paths,
      {
        skills: skills.skills,
        servers: mcp.servers.map((server) => ({
          ...server,
          tokens:
            costFor(server, mcp.sourceOf(server).raw.alwaysLoad)?.atStart ??
            null,
        })),
        root: project.root,
        repoKey: paths.repoKey(start),
      },
      createUsageStore(paths).cached()
    );
    const ctx: DoctorContext = {
      copilot,
      cwd: start,
      env,
      opencode,
      paths,
      platform,
      project,
      skills: { items: used.skills },
      mcp: { servers: used.servers },
      usage: used.period,
      hooks: { items: hookResult.hooks },
      plugins: { items: pluginResult.plugins },
      layers,
      renames,
      which,
      launchctlGetenv,
      line,
    };

    const findings: Finding[] = [];
    const ruleErrors: ReadError[] = [];
    for (const rule of rules) {
      try {
        findings.push(...rule.run(ctx));
      } catch (error) {
        ruleErrors.push({
          source: `rule ${rule.id}`,
          message: `failed (${(error as { code?: string; name?: string }).code ?? (error as { name?: string }).name})`,
        });
      }
    }
    findings.sort(
      (a, b) =>
        SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) ||
        a.id.localeCompare(b.id) ||
        a.file.localeCompare(b.file) ||
        (a.line ?? 0) - (b.line ?? 0)
    );
    const summary = Object.fromEntries(
      SEVERITIES.map((severity) => [
        severity,
        findings.filter((item) => item.severity === severity).length,
      ])
    ) as Record<Severity, number>;
    return {
      version: 1,
      project,
      findings,
      summary,
      errors: uniqueErrors([
        ...skills.errors,
        ...mcp.errors,
        ...hookResult.errors,
        ...pluginResult.errors,
        // Without a Copilot home nothing of Copilot applies, so its (repo file) read errors stay out of the report.
        ...(copilot.present ? copilot.errors : []),
        // Likewise without an OpenCode config directory.
        ...(opencode.present ? opencode.errors : []),
        ...readErrors,
        ...ruleErrors,
      ]),
    };
  };

  const printHuman = (data: DoctorReport): void => {
    const tilde = (text: string): string =>
      paths.home ? text.replaceAll(`${paths.home}/`, "~/") : text;
    if (data.findings.length === 0) {
      out("No problems found.");
    }
    for (const item of data.findings) {
      out(`${item.severity}  [${item.id}]  ${tilde(item.message)}`);
      out(`  ${tilde(item.file)}${item.line ? `:${item.line}` : ""}`);
      if (item.fix) {
        out(`  fix: ${tilde(item.fix).replaceAll("\n", "\n       ")}`);
      }
    }
    const { error, warning, info } = data.summary;
    if (data.findings.length > 0) {
      out(
        `\n${error} error${error === 1 ? "" : "s"}, ${warning} warning${warning === 1 ? "" : "s"}${info ? `, ${info} info` : ""}`
      );
    }
    for (const item of data.errors) {
      out(`warning: ${tilde(item.source)}: ${item.message}`);
    }
  };

  // Returns the exit code: 1 only when an error-severity finding exists, 2 for a bad folder.
  const run = ({
    path,
    json = false,
  }: {
    path?: string;
    json?: boolean;
  } = {}): number => {
    const cwd = resolve(path ?? process.cwd());
    if (!(existsSync(cwd) && statSync(cwd).isDirectory())) {
      err(`Not a folder: ${cwd}`);
      return 2;
    }
    const data = collect(cwd);
    if (json) {
      out(JSON.stringify(data, null, 2));
    } else {
      printHuman(data);
    }
    return data.summary.error > 0 ? 1 : 0;
  };

  return { collect, run };
};
