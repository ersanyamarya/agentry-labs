// `agentry opencode status [--json]`: what OpenCode loads for this folder, and what each Claude user item gets.
// Read-only: Phase 1 writes nothing and has no share verbs (see cli/docs/opencode-support.md).
// Exit codes: 0 read, 1 OpenCode not found, 2 usage.

import { createData } from "./data.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";

const { opencode: words } = messages();

export interface OpenCodeCommandArgs {
  action: "status";
  cwd?: string;
  json?: boolean;
}

export const createOpenCodeCommand = (paths: Paths) => {
  const tilde = (path: string): string =>
    paths.home && path.startsWith(`${paths.home}/`)
      ? `~${path.slice(paths.home.length)}`
      : path;

  const status = (cwd: string, json: boolean | undefined): number => {
    const state = createData({ makePaths: () => paths }).opencodeState(cwd);
    if (!state) {
      console.error(words.cli.noOpenCode(tilde(paths.opencodeDir)));
      return 1;
    }
    if (json) {
      console.log(JSON.stringify({ version: 1, ...state }, null, 2));
      return 0;
    }
    console.log(
      words.cli.home(
        tilde(state.home),
        state.configFile ? tilde(state.configFile) : words.cli.noConfig,
        state.shape
      )
    );
    console.log(words.cli.repo(cwd));
    if (state.instructions.length === 0) {
      console.log(words.cli.noInstructions);
    } else {
      console.log(words.cli.instructions(state.instructions.length));
      for (const item of state.instructions) {
        console.log(
          words.cli.instruction(item.scope, item.source, tilde(item.file))
        );
      }
    }
    if (state.mcp.length === 0) {
      console.log(words.cli.noMcp);
    } else {
      console.log(words.cli.mcp(state.mcp.length));
      for (const server of state.mcp) {
        console.log(
          words.cli.mcpServer(server.name, server.transport, server.disabled)
        );
      }
    }
    if (state.items.length === 0) {
      console.log(words.cli.noItems);
    } else {
      console.log(words.cli.items);
      for (const item of state.items) {
        console.log(
          words.cli.item(
            item.kind,
            item.name,
            words.states[item.state],
            item.why
          )
        );
      }
    }
    return 0;
  };

  const run = ({ action, cwd = process.cwd(), json }: OpenCodeCommandArgs) =>
    action === "status" ? status(cwd, json) : 2;

  return { run };
};
