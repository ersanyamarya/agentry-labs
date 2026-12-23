// What the user chose about coding agents, in <config dir>/agentry/harnesses.json:
//   { version: 1, on: ["codex"], keep: ["copilot:mcp/browse"] }
// on: the harness ids that get Claude's skills (Copilot and OpenCode are always on and not listed). keep: items that differ
// from Claude on purpose, which `agentry sync` then leaves alone without mentioning. Missing or unreadable reads as empty.

import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { atomicWrite } from "./fix.js";
import { isObject, list } from "./inventory/common.js";
import type { Paths } from "./paths.js";

export interface HarnessChoices {
  keep: string[];
  on: string[];
}

const strings = (value: unknown): string[] =>
  list(value).filter((item): item is string => typeof item === "string");

export const readChoices = (
  paths: Pick<Paths, "harnessChoices">
): HarnessChoices => {
  try {
    const json: unknown = JSON.parse(
      readFileSync(paths.harnessChoices, "utf8")
    );
    return isObject(json)
      ? { on: strings(json.on), keep: strings(json.keep) }
      : { on: [], keep: [] };
  } catch {
    return { on: [], keep: [] };
  }
};

export const writeChoices = (
  paths: Pick<Paths, "harnessChoices">,
  { keep, on }: HarnessChoices
): void => {
  const sorted = (items: string[]) => [...new Set(items)].sort();
  if (!existsSync(dirname(paths.harnessChoices))) {
    mkdirSync(dirname(paths.harnessChoices), { recursive: true });
  }
  atomicWrite(
    paths.harnessChoices,
    `${JSON.stringify({ version: 1, on: sorted(on), keep: sorted(keep) }, null, 2)}\n`
  );
};
