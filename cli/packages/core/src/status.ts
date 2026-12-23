// `agentry status`: what a Claude Code session in a folder loads (skills, MCP servers, hooks, plugins), where each comes
// from and what it costs. Costs are measured only where they can be read offline: a skill's description. An MCP
// server shows what `agentry mcp cost` last measured; without that, and for hook output, it is null, never guessed.

import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { type AgentStatus, agentsStatus } from "./agents-reconcile.js";
import { shareState } from "./copilot-share.js";
import { uniqueErrors } from "./inventory/common.js";
import { createCopilotReader } from "./inventory/copilot.js";
import { createHooksReader } from "./inventory/hooks.js";
import { createMcpReader } from "./inventory/mcp.js";
import { createPluginsReader } from "./inventory/plugins.js";
import { createSkillsReader } from "./inventory/skills.js";
import { createMcpCostStore, type SavedMcpCost } from "./mcp-cost-store.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import type {
  CopilotInventory,
  CopilotStatus,
  HookItem,
  MarketplaceItem,
  McpServerItem,
  PluginItem,
  ReadError,
  SkillItem,
  SkippedSkills,
  UsagePeriod,
} from "./types.js";
import { withUsage } from "./usage-match.js";
import { createUsageStore } from "./usage-store.js";

const MCP_TOOLS = "MCP tool lists";

const clip = (text: string): string =>
  text.length > 110 ? `${text.slice(0, 107)}...` : text;

const withoutErrors = ({
  errors: _errors,
  ...rest
}: CopilotInventory): Omit<CopilotInventory, "errors"> => rest;

const KIND_KEYS = {
  skill: "skills",
  agent: "agents",
  rule: "rules",
  mcp: "mcp",
} as const;

const loads = (skill: SkillItem): boolean => skill.state === "active";

/** The `agentry status --json` document. */
export interface StatusData {
  /** The present agents: what `agentry sync` would change (`differ`) and what it leaves alone (`left`). */
  agents: AgentStatus[];
  /** What Copilot loads here; null when there is no Copilot home. */
  copilot: CopilotStatus | null;
  errors: ReadError[];
  hooks: { items: (HookItem & { tokens: null })[]; disableAllHooks: boolean };
  /** `cost` is the last `agentry mcp cost` result; `tokens` is its at-start number, null when there is none. */
  mcp: {
    servers: (McpServerItem & {
      cost?: SavedMcpCost;
      tokens: number | null;
    })[];
  };
  plugins: {
    items: (PluginItem & { skillTokens: number })[];
    marketplaces: MarketplaceItem[];
  };
  project: { cwd: string; root: string; repoKey: string; trusted: boolean };
  skills: { items: SkillItem[]; skipped: SkippedSkills[] };
  tokens: { measured: number; unit: string; notMeasured: string[] };
  /** The period behind each item's `usage`, as last read by `agentry usage` or a UI; absent when nothing was read yet. */
  usage?: UsagePeriod;
  version: 1;
}

export interface StatusOptions {
  err?: (text: string) => void;
  out?: (text: string) => void;
  platform?: NodeJS.Platform;
  /** False leaves out what the last reading of the logs says about use. */
  usage?: boolean;
}

export const createStatus = (
  paths: Paths,
  {
    out = console.log,
    err = console.error,
    platform = process.platform,
    usage = true,
  }: StatusOptions = {}
) => {
  const skillsReader = createSkillsReader(paths);
  const mcpReader = createMcpReader(paths, { platform });
  const hooksReader = createHooksReader(paths);
  const pluginsReader = createPluginsReader(paths);
  const copilotReader = createCopilotReader(paths);

  const sharedNames = (cwd: string): CopilotStatus["shared"] => {
    const shared: CopilotStatus["shared"] = {
      skills: [],
      agents: [],
      rules: [],
      mcp: [],
    };
    for (const item of shareState(paths, cwd)) {
      if (item.state === "shared") {
        shared[KIND_KEYS[item.kind]].push(item.name);
      }
    }
    return shared;
  };

  const collect = (cwd: string = process.cwd()): StatusData => {
    const start = resolve(cwd);
    const skillResult = skillsReader.read({ cwd: start });
    const mcpResult = mcpReader.read({ cwd: start });
    const hookResult = hooksReader.read({ cwd: start });
    const pluginResult = pluginsReader.read({ cwd: start });
    const copilotResult = copilotReader.read({ cwd: start });

    const skillTokens = skillResult.skills
      .filter(loads)
      .reduce((total, skill) => total + (skill.tokens ?? 0), 0);
    const plugins = pluginResult.plugins.map((plugin) => ({
      ...plugin,
      skillTokens: skillResult.skills
        .filter((skill) => skill.plugin === plugin.id && loads(skill))
        .reduce((total, skill) => total + (skill.tokens ?? 0), 0),
    }));
    const errors = uniqueErrors([
      ...skillResult.errors,
      ...mcpResult.errors,
      ...hookResult.errors,
      ...pluginResult.errors,
      ...(copilotResult.present ? copilotResult.errors : []),
    ]);

    const costFor = createMcpCostStore(paths).load();
    const servers = mcpResult.servers.map((server) => {
      const cost = costFor(server, mcpResult.sourceOf(server).raw.alwaysLoad);
      return {
        ...server,
        tokens: cost?.atStart ?? null,
        ...(cost && { cost }),
      };
    });
    const loaded = servers.filter(
      (server) => server.state === "active" && server.loadsIn.includes("cli")
    );
    const allMeasured =
      loaded.length > 0 && loaded.every(({ cost }) => cost && !cost.stale);

    const root = paths.projectRoot(start);
    const repoKey = paths.repoKey(start);
    const used = withUsage(
      paths,
      { skills: skillResult.skills, servers, root, repoKey },
      usage ? createUsageStore(paths).cached() : null
    );

    return {
      version: 1,
      project: {
        cwd: start,
        root,
        repoKey,
        trusted: hookResult.trusted,
      },
      skills: { items: used.skills, skipped: skillResult.skipped },
      mcp: { servers: used.servers },
      ...(used.period && { usage: used.period }),
      hooks: {
        items: hookResult.hooks.map((hook) => ({ ...hook, tokens: null })),
        disableAllHooks: hookResult.disableAllHooks,
      },
      plugins: { items: plugins, marketplaces: pluginResult.marketplaces },
      tokens: {
        measured: skillTokens,
        unit: "estimated tokens (characters / 4) of skill descriptions",
        notMeasured: [...(allMeasured ? [] : [MCP_TOOLS]), "hook output"],
      },
      errors,
      copilot: copilotResult.present
        ? {
            home: paths.copilotDir,
            ...withoutErrors(copilotResult),
            shared: sharedNames(start),
          }
        : null,
      agents: agentsStatus(paths, start),
    };
  };

  const printHuman = (data: StatusData): void => {
    const tilde = (path: string): string =>
      paths.home && path.startsWith(`${paths.home}/`)
        ? `~${path.slice(paths.home.length)}`
        : path;
    const { skills, mcp, hooks, plugins, tokens } = data;
    out(
      `Project: ${tilde(data.project.cwd)}${data.project.trusted ? "" : " (not trusted: project hooks and approvals do not apply)"}`
    );

    const own = skills.items.filter((skill) => skill.scope !== "plugin");
    out(
      `\nSkills: ${skills.items.length} (~${tokens.measured} tokens in every session)`
    );
    for (const skill of own) {
      const detail =
        skill.kind === "file"
          ? ""
          : skill.kind === "broken"
            ? ` BROKEN link to ${tilde(skill.target ?? skill.source)}`
            : ` -> ${skill.shelfGroup ? `shelf/${skill.shelfGroup}` : tilde(skill.target as string)}`;
      out(
        `  ${skill.name}  [${skill.scope}]  ${skill.tokens === null ? "-" : `~${skill.tokens}`}  ${tilde(skill.source)}${detail}`
      );
    }
    for (const plugin of plugins.items) {
      const mine = skills.items.filter((skill) => skill.plugin === plugin.id);
      if (mine.length > 0) {
        out(
          `  ${plugin.name}:* (${mine.length} skills, ${plugin.state})  ~${plugin.skillTokens}  ${tilde(plugin.installPath as string)}/skills`
        );
      }
    }
    for (const skipped of skills.skipped) {
      out(
        `  (skipped ${tilde(skipped.path)}: ${skipped.reason}, ${skipped.count} entries)`
      );
    }

    out(
      `\nMCP servers: ${mcp.servers.length}${tokens.notMeasured.includes(MCP_TOOLS) ? " (measure their tool lists with agentry mcp cost)" : ""}`
    );
    for (const server of mcp.servers) {
      const target =
        server.url ?? [server.command, ...(server.args ?? [])].join(" ");
      out(
        `  ${server.name}  [${server.scope}, ${server.state}]  ${server.transport}  ${target}`
      );
      out(`    ${tilde(server.source)}`);
      if (server.cost) {
        const { tools, atStart, upfront, measuredAt, stale } = server.cost;
        out(
          `    ~${atStart} tokens at start, ~${upfront} if loaded upfront, ${tools} ${tools === 1 ? "tool" : "tools"} (measured ${measuredAt.slice(0, 10)}${stale ? "; the config changed since" : ""})`
        );
      }
    }

    out(
      `\nHooks: ${hooks.items.length} (output not measured${hooks.disableAllHooks ? "; disableAllHooks is on" : ""})`
    );
    for (const hook of hooks.items) {
      out(
        `  ${hook.event}  ${hook.matcher}  [${hook.scope}${hook.plugin ? `: ${hook.plugin}` : ""}, ${hook.state}]  ${clip(hook.command ?? `(${hook.type})`)}`
      );
      out(`    ${tilde(hook.source)}`);
    }

    const { copilot } = data;
    if (copilot) {
      const names = (items: { name: string }[]): string =>
        items.map((item) => item.name).join(", ");
      out(
        `\nCopilot: ${tilde(copilot.home)}${copilot.trusted ? "" : " (folder not trusted: repo MCP servers and hooks do not load)"}`
      );
      out(
        `  Skills: ${copilot.skills.length}${copilot.skills.length > 0 ? ` (${names(copilot.skills)})` : ""}`
      );
      for (const skill of copilot.skills.filter(
        (item) => item.state === "broken"
      )) {
        out(`    BROKEN ${skill.name}: ${tilde(skill.target ?? skill.source)}`);
      }
      out(`  Instructions: ${copilot.instructions.length}`);
      for (const item of copilot.instructions) {
        out(
          `    ${tilde(item.file)}${item.applyTo ? `  applyTo ${item.applyTo}` : ""}`
        );
      }
      out(`  Hooks: ${copilot.hooks.length}`);
      for (const hook of copilot.hooks) {
        out(
          `    ${hook.event}  [${hook.scope}]  ${clip(hook.command ?? "(no command)")}`
        );
      }
      out(
        `  MCP servers: ${copilot.mcp.length}${copilot.mcp.length > 0 ? ` (${names(copilot.mcp)})` : ""}`
      );
      for (const server of copilot.mcp) {
        const target =
          server.url ?? [server.command, ...(server.args ?? [])].join(" ");
        out(
          `    ${server.name}  [${server.scope}${server.disabled ? ", disabled" : ""}]  ${server.transport}  ${target}`
        );
      }
      out(
        `  Agents: ${copilot.agents.length}${copilot.agents.length > 0 ? ` (${names(copilot.agents)})` : ""}`
      );
      out(
        `  ${
          copilot.signedIn
            ? messages().copilot.cli.sharedLine({
                skills: copilot.shared.skills.length,
                agents: copilot.shared.agents.length,
                rules: copilot.shared.rules.length,
                mcp: copilot.shared.mcp.length,
              })
            : messages().copilot.signedOut
        }`
      );
      out(
        `  Co-authored-by trailer: ${copilot.includeCoAuthoredBy ? "on" : "off"}`
      );
    }

    const words = messages().agentStatus;
    for (const agent of data.agents) {
      out(
        `${data.copilot ? "" : "\n"}${agent.differ === 0 ? words.inSync(agent.label) : words.differ(agent.label, agent.differ)}${agent.left > 0 ? words.left(agent.left) : ""}`
      );
    }

    out(
      `\nMeasured: ~${tokens.measured} tokens (skill descriptions). Not measured: ${tokens.notMeasured.join(", ")}.`
    );
    for (const error of data.errors) {
      out(`warning: ${tilde(error.source)}: ${error.message}`);
    }
  };

  // Returns the exit code.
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
    return 0;
  };

  return { collect, run };
};
