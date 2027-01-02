// Which coding agent programs are on this machine, and how much of the Claude user setup each one gets. Read-only, and it
// starts no program: it looks at folders, PATH, /Applications and editor extension folders.
//
// A settings folder stays behind when a program is removed, so a folder alone is "settings", never "installed".

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { shareState } from "./copilot-share.js";
import { readChoices } from "./harness-choices.js";
import {
  claudeInstructions,
  instructionsStates,
  instructionsTarget,
} from "./harness-instructions.js";
import { harnessMcpStates, mcpTarget } from "./harness-mcp.js";
import { canTurn, harnessFolders, harnessSkillDirs } from "./harness-skills.js";
import {
  type HarnessItem,
  harnessSummary,
  type Share,
} from "./harness-summary.js";
import { HARNESSES, type Harness } from "./harnesses.js";
import { messages } from "./messages.js";
import { opencodeMcpStates, opencodeRuleStates } from "./opencode-share.js";
import type { Paths } from "./paths.js";

const text = messages().harness;

export interface HarnessOptions {
  /** Folders that hold macOS apps. */
  appDirs?: string[];
  env?: NodeJS.ProcessEnv;
  harnesses?: Harness[];
  out?: (text: string) => void;
}

const EXTENSION_DIRS = [
  ".vscode",
  ".vscode-insiders",
  ".vscode-oss",
  ".cursor",
  ".windsurf",
].map((dir) => join(dir, "extensions"));
// An app started from the Dock has a short PATH, so the usual install folders are always looked at.
const HOME_BINS = [".local/bin", ".bun/bin", ".local/share/mise/shims"];
const SYSTEM_BINS = ["/opt/homebrew/bin", "/usr/local/bin"];

const namesIn = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

const skillsIn = (dir: string): string[] =>
  namesIn(dir).filter((name) => existsSync(join(dir, name, "SKILL.md")));

// A command that can start: not a link to nothing, nor a small shell launcher (`exec /path/to/program "$@"`) whose program
// was removed. The launcher is read, never run.
const LAUNCHER = /^exec\s+"?(\/[^\s"$]+)/m;
const works = (file: string): boolean => {
  try {
    if (statSync(file).size > 4096) {
      return true;
    }
    const script = readFileSync(file, "utf8");
    const program = script.startsWith("#!") && LAUNCHER.exec(script)?.[1];
    return !program || existsSync(program);
  } catch {
    return existsSync(file);
  }
};

const share = (states: { state: string }[]): Share => ({
  shared: states.filter(
    ({ state }) => !["notShared", "repoWins"].includes(state)
  ).length,
  total: states.length,
});

export const createHarnesses = (
  paths: Paths,
  {
    env = process.env,
    // A test or demo home (AGENTRY_HOME) must not show what the real machine has.
    appDirs = paths.home === homedir()
      ? ["/Applications", join(paths.home, "Applications")]
      : [join(paths.home, "Applications")],
    harnesses = HARNESSES,
    out = console.log,
  }: HarnessOptions = {}
) => {
  const tilde = (file: string): string =>
    file.startsWith(`${paths.home}/`)
      ? `~${file.slice(paths.home.length)}`
      : file;
  const entries = (cwd: string = process.cwd()): HarnessItem[] => {
    const bins = [
      ...new Set([
        ...(env.PATH ?? "").split(delimiter).filter(Boolean),
        ...HOME_BINS.map((dir) => join(paths.home, dir)),
        ...(paths.home === homedir() ? SYSTEM_BINS : []),
      ]),
    ].map((dir) => ({ dir, names: new Set(namesIn(dir)) }));
    const apps = appDirs.flatMap((dir) =>
      namesIn(dir).map((name) => join(dir, name))
    );
    const extensions = EXTENSION_DIRS.flatMap((dir) =>
      namesIn(join(paths.home, dir)).map((name) => name.toLowerCase())
    );
    const { on } = readChoices(paths);
    const claudeSkills = skillsIn(join(paths.configDir, "skills"));

    const installedBy = (harness: Harness, hasFolder: boolean): string[] => {
      const commands =
        harness.ambiguousCommand && !hasFolder ? [] : (harness.commands ?? []);
      return [
        ...commands.flatMap((command) => {
          const bin = bins.find(
            ({ dir, names }) => names.has(command) && works(join(dir, command))
          );
          return bin ? [join(bin.dir, command)] : [];
        }),
        ...(harness.apps ?? []).flatMap((name) =>
          apps.filter((app) => app.endsWith(`/${name}.app`))
        ),
        ...(harness.extensions ?? []).filter((id) =>
          extensions.some((name) => new RegExp(`^${id}-\\d`).test(name))
        ),
      ];
    };

    const instructionsTotal = claudeInstructions(paths).length;
    const shares = (
      harness: Harness
    ): Pick<HarnessItem, "instructions" | "mcp"> => {
      const { id } = harness;
      if (id === "github-copilot") {
        const states = shareState(paths, cwd);
        const of = (kind: string) =>
          share(states.filter((item) => item.kind === kind));
        return { instructions: of("rule"), mcp: of("mcp") };
      }
      if (id === "opencode") {
        return {
          instructions: share(opencodeRuleStates(paths)),
          mcp: share(opencodeMcpStates(paths)),
        };
      }
      const target = instructionsTarget(paths, harness);
      const servers = mcpTarget(paths, harness);
      return {
        instructions: target
          ? {
              shared:
                instructionsStates(paths, target)[0]?.state === "shared"
                  ? instructionsTotal
                  : 0,
              total: instructionsTotal,
            }
          : null,
        mcp: servers
          ? share(
              harnessMcpStates(paths, servers).map(({ there }) => ({
                state: there ? "shared" : "notShared",
              }))
            )
          : null,
      };
    };

    return harnesses
      .flatMap((harness): HarnessItem[] => {
        const folders = harnessFolders(paths, harness, env).filter((dir) =>
          existsSync(dir)
        );
        const installed = installedBy(harness, folders.length > 0);
        if (folders.length + installed.length === 0) {
          return [];
        }
        const source = harness.id === "claude-code";
        const readsClaudeSkills = source || Boolean(harness.readsClaudeSkills);
        const own = new Set(
          readsClaudeSkills
            ? claudeSkills
            : harnessSkillDirs(paths, harness, env).flatMap(skillsIn)
        );
        return [
          {
            id: harness.id,
            name: harness.name,
            state: installed.length > 0 ? "installed" : "settings",
            checkable: Boolean(
              harness.commands ?? harness.apps ?? harness.extensions
            ),
            evidence: [...installed, ...folders].map(tilde),
            source,
            canTurn: canTurn(harness),
            on: !canTurn(harness) || on.includes(harness.id),
            readsClaudeSkills,
            skills: {
              shared: claudeSkills.filter((name) => own.has(name)).length,
              total: claudeSkills.length,
            },
            ...(harness.instructionsInSettings && {
              instructionsInSettings: true,
            }),
            ...(harness.readsClaudeInstructions && {
              readsClaudeInstructions: true,
            }),
            ...shares(harness),
          },
        ];
      })
      .sort(
        (a, b) =>
          Number(b.state === "installed") - Number(a.state === "installed")
      );
  };

  const list = ({ json = false }: { json?: boolean } = {}): number => {
    const all = entries();
    if (json) {
      out(JSON.stringify(all, null, 2));
      return 0;
    }
    if (all.length === 0) {
      out(text.none);
      return 0;
    }
    const width = Math.max(...all.map(({ name }) => name.length));
    for (const state of ["installed", "settings"] as const) {
      const mine = all.filter((item) => item.state === state);
      if (mine.length > 0) {
        out(text.headings[state]);
        for (const item of mine) {
          const switched = item.canTurn ? `${text.turned(item.on)}: ` : "";
          out(
            `  ${item.name.padEnd(width)}  ${switched}${harnessSummary(item)}`
          );
          out(`  ${"".padEnd(width)}  ${item.evidence.join(", ")}`);
        }
        out("");
      }
    }
    out(text.hint);
    if (all.some((item) => item.canTurn && !item.on)) {
      out(text.turnHint);
    }
    return 0;
  };

  return { entries, list };
};
