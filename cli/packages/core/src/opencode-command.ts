// `agentry opencode status | share | unshare`: what OpenCode loads for this folder, and the share of Claude user items
// with it. Sharing is global (OpenCode's user config), so it applies to all projects. Every write goes through the fix
// engine inside opencode-share.ts (preview, confirm or --yes, backup set, `agentry fix --undo`).
// Exit codes: 0 done, previewed, declined or already so; 1 refused or failed; 2 usage.

import { claudeUserServers } from "./copilot-mcp.js";
import { claudeShareItems } from "./copilot-share.js";
import { createData } from "./data.js";
import { messages } from "./messages.js";
import { createOpenCodeShare } from "./opencode-share.js";
import type { Paths } from "./paths.js";
import type { FixOptions } from "./types.js";

const { opencode: words, core } = messages();
const text = words.cli;

export type OpenCodeAction = "status" | "share" | "unshare";

type ItemKind = "skill" | "agent" | "rule" | "mcp";
const KINDS: ItemKind[] = ["skill", "agent", "rule", "mcp"];

export interface OpenCodeCommandArgs {
  action: OpenCodeAction;
  dryRun?: boolean;
  json?: boolean;
  /** skill, agent, rule or mcp; omitted: the one kind the name stands for. */
  kind?: string;
  /** share and unshare: the item name. */
  name?: string;
  yes?: boolean;
}

export const createOpenCodeCommand = (
  paths: Paths,
  options: FixOptions = {}
) => {
  const tilde = (path: string): string =>
    paths.home && path.startsWith(`${paths.home}/`)
      ? `~${path.slice(paths.home.length)}`
      : path;

  const status = (cwd: string, json: boolean | undefined): number => {
    const state = createData({ makePaths: () => paths }).opencodeState(cwd);
    if (!state) {
      console.error(text.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    if (json) {
      console.log(JSON.stringify({ version: 1, ...state }, null, 2));
      return 0;
    }
    console.log(
      text.home(
        tilde(state.home),
        state.configFile ? tilde(state.configFile) : text.noConfig,
        state.shape
      )
    );
    console.log(text.repo(cwd));
    if (state.instructions.length === 0) {
      console.log(text.noInstructions);
    } else {
      console.log(text.instructions(state.instructions.length));
      for (const item of state.instructions) {
        console.log(
          text.instruction(item.scope, item.source, tilde(item.file))
        );
      }
    }
    if (state.mcp.length === 0) {
      console.log(text.noMcp);
    } else {
      console.log(text.mcp(state.mcp.length));
      for (const server of state.mcp) {
        console.log(
          text.mcpServer(server.name, server.transport, server.disabled)
        );
      }
    }
    if (state.items.length === 0) {
      console.log(text.noItems);
    } else {
      console.log(text.items);
      for (const item of state.items) {
        console.log(
          text.item(item.kind, item.name, words.states[item.state], item.why)
        );
      }
    }
    return 0;
  };

  // The kind of the one Claude user item `name` stands for, or a usage/refusal exit code.
  const resolveKind = (
    name: string,
    kind: string | undefined
  ): ItemKind | number => {
    if (kind !== undefined) {
      if (!KINDS.includes(kind as ItemKind)) {
        console.error(text.badKind(kind));
        return 2;
      }
      return kind as ItemKind;
    }
    const found: ItemKind[] = claudeShareItems(paths)
      .filter((item) => item.name === name)
      .map((item) => item.kind);
    if (Object.hasOwn(claudeUserServers(paths), name)) {
      found.push("mcp");
    }
    if (found.length === 0) {
      console.error(core.refused(text.noItem(name)));
      return 1;
    }
    if (found.length > 1) {
      console.error(text.ambiguous(name, found.join(", ")));
      return 2;
    }
    return found[0];
  };

  const run = async ({
    action,
    name,
    kind,
    json,
    yes,
    dryRun,
  }: OpenCodeCommandArgs): Promise<number> => {
    if (yes && dryRun) {
      console.error(text.yesAndDryRun);
      return 2;
    }
    if (action === "status") {
      return status(process.cwd(), json);
    }
    if (json && !(yes || dryRun)) {
      console.error(text.jsonNeedsYes);
      return 2;
    }
    if (name === undefined) {
      return 2;
    }
    const resolved = resolveKind(name, kind);
    if (typeof resolved === "number") {
      return resolved;
    }
    const lines: string[] = [];
    const errors: string[] = [];
    const io = json
      ? {
          out: (line: unknown) => lines.push(String(line)),
          err: (line: unknown) => errors.push(String(line)),
          warn: (line: unknown) => errors.push(String(line)),
        }
      : {};
    let code = 0;
    if (resolved === "skill") {
      // OpenCode reads ~/.claude/skills itself: nothing to write.
      (json ? lines.push.bind(lines) : console.log)(text.nativeSkill(name));
    } else {
      const share = createOpenCodeShare(paths, { ...options, ...io });
      code = await share[action]({ kind: resolved, name, yes, dryRun });
    }
    if (json) {
      console.log(
        JSON.stringify(
          {
            version: 1,
            action,
            ok: code === 0,
            exitCode: code,
            dryRun: Boolean(dryRun),
            kind: resolved,
            name,
            output: lines,
            errors,
          },
          null,
          2
        )
      );
    }
    return code;
  };

  return { run };
};
