// What one coding agent gets, as data and as one line. No Node imports: the web UI uses it in the browser.

import { messages } from "./messages.js";

const text = messages().harness;

export interface Share {
  shared: number;
  total: number;
}

export interface HarnessItem {
  /** It can be turned on and off: not Claude Code, not Copilot or OpenCode (always on), not one that reads Claude's skills. */
  canTurn: boolean;
  /** False when agentry knows no command, app or extension for it, so "installed" cannot be told. */
  checkable: boolean;
  /** The commands, apps, extensions and settings folders that were found. */
  evidence: string[];
  id: string;
  /** null: agentry does not share this with it yet. */
  instructions: Share | null;
  /** It keeps instructions in its own settings, where agentry cannot put them. */
  instructionsInSettings?: boolean;
  mcp: Share | null;
  name: string;
  /** It gets your skills. Always true when canTurn is false. */
  on: boolean;
  /** It loads ~/.claude/CLAUDE.md by itself. */
  readsClaudeInstructions?: boolean;
  readsClaudeSkills: boolean;
  skills: Share;
  /** Claude Code: where the shared setup comes from. */
  source: boolean;
  state: "installed" | "settings";
}

const instructionsSummary = (item: HarnessItem): string => {
  if (item.readsClaudeInstructions) {
    return text.readsClaudeInstructions;
  }
  return item.instructionsInSettings
    ? text.inSettings
    : text.share(text.kinds.instructions, item.instructions);
};

/** "skills 12 of 14, instructions 2 of 2, MCP servers not shared yet": one line, the same in the CLI and both UIs. */
export const harnessSummary = (item: HarnessItem): string =>
  item.source
    ? text.source
    : [
        item.readsClaudeSkills
          ? text.readsClaudeSkills
          : text.share(text.kinds.skills, item.skills),
        instructionsSummary(item),
        item.mcp ? text.share(text.kinds.mcp, item.mcp) : text.byHand,
      ].join(", ");
