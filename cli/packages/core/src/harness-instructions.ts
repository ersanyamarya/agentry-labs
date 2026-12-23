// Claude's personal instructions (~/.claude/CLAUDE.md and the user rules) for the coding agents that are turned on, as one
// marked section in the file each one reads for all projects (`instructions` in harnesses.ts). Copilot and OpenCode have
// their own rule sharing.
//
// Everything outside the markers stays byte for byte the same: the record keeps what was put between the user's text and
// the section, so taking the section out gives the old file back, and a file agentry created is deleted once it is empty.
// A file that is itself Claude's (a link to ~/.claude/CLAUDE.md) is never written to.
//
// Every write goes through the fix engine. Store <config dir>/agentry/instructions.json, keyed by file:
// { path, sha256 (of the section), target (the text before it), created? (agentry made the file), sharedAt }.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import {
  claudeShareItems,
  parseShareStore,
  type ShareRecord,
  type ShareStore,
} from "./copilot-share.js";
import { createFix, pathSnapshot } from "./fix.js";
import { type HarnessChoices, readChoices } from "./harness-choices.js";
import {
  canTurn,
  expandHarnessPath,
  harnessFolders,
  isClaudeFolder,
} from "./harness-skills.js";
import { HARNESSES, type Harness } from "./harnesses.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import type { AnyDriftItem } from "./share-drift.js";
import type { DoctorLike, Finding, Fix, FixOptions } from "./types.js";

const RULE = "harness-instructions";
const { core, instructions: words, sync } = messages();
export const START =
  "<!-- agentry:start - from ~/.claude; edit it there, then run agentry sync -->";
export const END = "<!-- agentry:end -->";

export interface InstructionsTarget {
  file: string;
  id: string;
  name: string;
}

const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

const read = (file: string): string | undefined => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
};

/** The file one harness reads for all projects; undefined when agentry knows none. */
export const instructionsFile = (
  paths: Pick<Paths, "home">,
  harness: Harness
): string | undefined =>
  harness.instructions &&
  expandHarnessPath(paths, harness, harness.instructions);

/** The file of one harness that can be turned on, unless it is Claude's own through a link. */
export const instructionsTarget = (
  paths: Paths,
  harness: Harness
): InstructionsTarget | undefined => {
  const file = canTurn(harness) ? instructionsFile(paths, harness) : undefined;
  return file && !isClaudeFolder(paths, file)
    ? { file, id: harness.id, name: harness.name }
    : undefined;
};

export const instructionsTargets = (
  paths: Paths,
  { on }: Pick<HarnessChoices, "on"> = readChoices(paths)
): InstructionsTarget[] =>
  HARNESSES.filter(
    (harness) =>
      on.includes(harness.id) && harnessFolders(paths, harness).some(existsSync)
  ).flatMap((harness) => instructionsTarget(paths, harness) ?? []);

/** A file with text that makes the harness ignore its instructions file (Codex: AGENTS.override.md). */
export const overrideFile = (
  paths: Pick<Paths, "home">,
  harness: Harness
): string | undefined => {
  const file = instructionsFile(paths, harness);
  const override =
    file && harness.overrideFile && join(dirname(file), harness.overrideFile);
  return override && read(override)?.trim() ? override : undefined;
};

// ---- the section ----

// A rule for some files only (`paths:` in its frontmatter) says so in words: these files have no such field.
const ruleText = (text: string): string => {
  const front = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  if (!front) {
    return text.trim();
  }
  const body = text.slice(front[0].length).trim();
  const lines = (front[1] as string).split(/\r?\n/);
  const at = lines.findIndex((line) => /^paths:/.test(line));
  if (at === -1) {
    return body;
  }
  const own = (lines[at] as string).slice("paths:".length).trim();
  const listed: string[] = [];
  for (const line of lines.slice(at + 1)) {
    const item = /^\s*-\s+(.+)$/.exec(line)?.[1];
    if (!item) {
      break;
    }
    listed.push(item);
  }
  const globs = (own ? own.replace(/^\[|\]$/g, "").split(",") : listed)
    .map((glob) => glob.trim().replace(/^(["'])(.*)\1$/, "$2"))
    .filter(Boolean);
  return globs.length > 0
    ? `${words.onlyFor(globs.join(", "))}\n\n${body}`
    : body;
};

/** What Claude has for all projects: CLAUDE.md first, then the rules by name; empty files are left out. */
export const claudeInstructions = (paths: Paths): string[] =>
  [
    read(join(paths.configDir, "CLAUDE.md"))?.trim() ?? "",
    ...claudeShareItems(paths)
      .filter(({ kind }) => kind === "rule")
      .map(({ source }) => ruleText(read(source) ?? "")),
  ].filter(Boolean);

const wanted = (paths: Paths): string | undefined => {
  const parts = claudeInstructions(paths);
  return parts.length > 0
    ? `${START}\n\n${parts.join("\n\n")}\n\n${END}\n`
    : undefined;
};

/** Where the section is in a file's text; "broken" when only one marker is there, or more than one of either. */
const locate = (
  text: string
): { from: number; to: number } | "broken" | undefined => {
  const starts = text.split(START).length - 1;
  const ends = text.split(END).length - 1;
  if (starts === 0 && ends === 0) {
    return undefined;
  }
  const from = text.indexOf(START);
  const end = text.indexOf(END);
  if (starts !== 1 || ends !== 1 || end < from) {
    return "broken";
  }
  const after = end + END.length;
  return { from, to: text[after] === "\n" ? after + 1 : after };
};

const sectionOf = (file: string): string | "broken" | undefined => {
  const text = read(file) ?? "";
  const at = locate(text);
  return at === undefined || at === "broken" ? at : text.slice(at.from, at.to);
};

const readStore = (paths: Pick<Paths, "harnessInstructions">): ShareStore =>
  parseShareStore(read(paths.harnessInstructions));

/** The one item of a target, with the words share-drift.ts uses; nothing when agentry never wrote there. */
export const instructionsDrift = (
  paths: Paths,
  { file, id }: Pick<InstructionsTarget, "file" | "id">
): AnyDriftItem[] => {
  const record = readStore(paths).items[file];
  if (!record) {
    return [];
  }
  const base = {
    target: id,
    kind: "instructions" as const,
    name: basename(file),
  };
  const want = wanted(paths);
  const section = sectionOf(file);
  if (section === undefined) {
    return [
      want === undefined
        ? { ...base, drift: "gone", idle: true }
        : { ...base, drift: "changed", why: sync.drift.missing },
    ];
  }
  if (section === "broken" || sha256(section) !== record.sha256) {
    return [
      want === undefined
        ? { ...base, drift: "gone", why: sync.drift.goneChanged }
        : { ...base, drift: "changed", why: words.edited },
    ];
  }
  return [
    {
      ...base,
      drift: want === undefined ? "gone" : want === section ? "ok" : "outdated",
    },
  ];
};

export const instructionsStates = (
  paths: Paths,
  { file }: Pick<InstructionsTarget, "file">
): {
  kind: "instructions";
  name: string;
  state: "shared" | "notShared" | "other";
  why?: string;
}[] => {
  const want = wanted(paths);
  if (want === undefined) {
    return [];
  }
  const base = { kind: "instructions" as const, name: basename(file) };
  const section = sectionOf(file);
  if (section === undefined) {
    return [{ ...base, state: "notShared" }];
  }
  return [
    section === want
      ? { ...base, state: "shared" }
      : { ...base, state: "other", why: words.edited },
  ];
};

// ---- changing it ----

interface InstructionsArgs {
  dryRun?: boolean;
  path?: string;
  /** unshare only: also when the section was edited. */
  replace?: boolean;
  yes?: boolean;
}

export const createInstructions = (
  paths: Paths,
  { file, name }: Pick<InstructionsTarget, "file" | "name">,
  { out = console.log, err = console.error, ...fixOptions }: FixOptions = {}
) => {
  const now = fixOptions.now ?? (() => new Date());
  const tilde = (path: string): string => path.replace(`${paths.home}/`, "~/");
  const refuse = (why: string): number => {
    err(core.refused(why));
    return 1;
  };

  // The edit (or the file's removal) and its record, in one backup set. `section` undefined takes the section out.
  const run = async (
    section: string | undefined,
    record: ShareRecord | undefined,
    { path, yes = false, dryRun = false }: InstructionsArgs
  ): Promise<number> => {
    const cwd = resolve(path ?? process.cwd());
    const before = read(file) ?? "";
    const at = locate(before);
    const span = typeof at === "object" ? at : undefined;
    const gap =
      span === undefined
        ? before === ""
          ? ""
          : before.endsWith("\n")
            ? "\n"
            : "\n\n"
        : (record?.target ?? "");
    const edit = (text: string): string => {
      const place = locate(text);
      if (place === "broken") {
        return text;
      }
      if (section !== undefined) {
        return place
          ? text.slice(0, place.from) + section + text.slice(place.to)
          : text + gap + section;
      }
      if (!place) {
        return text;
      }
      const head = text.slice(0, place.from);
      return (
        (gap && head.endsWith(gap) ? head.slice(0, -gap.length) : head) +
        text.slice(place.to)
      );
    };
    const remove =
      section === undefined &&
      record?.created !== undefined &&
      edit(before) === "" &&
      pathSnapshot(file).kind === "file";
    const describe = () =>
      words.describe(section !== undefined, name, tilde(file));
    const finding: Finding = {
      id: RULE,
      severity: "info",
      message: describe(),
      file,
    };
    const done = () => {
      const saved = readStore(paths).items[file];
      return (
        sectionOf(file) === section &&
        saved?.sha256 === (section && sha256(section))
      );
    };
    const doctor = (): DoctorLike => ({
      collect: () => ({
        project: { cwd, root: paths.projectRoot(cwd) },
        findings: done() ? [] : [finding],
        errors: [],
      }),
    });
    const fixes: Fix[] = [
      remove
        ? { ruleId: RULE, file, describe, change: { remove: sha256(before) } }
        : {
            ruleId: RULE,
            file,
            createParents: true,
            describe,
            apply: (text) => edit(text ?? ""),
          },
      {
        ruleId: RULE,
        file: paths.harnessInstructions,
        createParents: true,
        describe: () =>
          messages().copilot.describeRecord(tilde(paths.harnessInstructions)),
        apply: (text) => {
          const store = parseShareStore(text);
          if (section === undefined) {
            delete store.items[file];
          } else {
            store.items[file] = {
              path: file,
              sha256: sha256(section),
              target: gap,
              sharedAt: now().toISOString(),
              ...((span
                ? record?.created !== undefined
                : !existsSync(file)) && {
                created: [["file"]],
              }),
            };
          }
          return `${JSON.stringify(store, null, 2)}\n`;
        },
      },
    ];
    return await createFix(paths, {
      out,
      err,
      ...fixOptions,
      doctor,
      fixes: { [RULE]: () => fixes },
    }).run({ path: cwd, yes, dryRun });
  };

  /** Writes the section, or updates it in place while it is still what agentry wrote. */
  const share = async (args: InstructionsArgs = {}): Promise<number> => {
    const want = wanted(paths);
    if (want === undefined) {
      return refuse(words.nothing);
    }
    if (want.split(START).length !== 2 || want.split(END).length !== 2) {
      return refuse(words.hasMarkers);
    }
    if (isClaudeFolder(paths, file)) {
      return refuse(messages().copilot.insideClaude(tilde(file)));
    }
    const record = readStore(paths).items[file];
    const section = sectionOf(file);
    if (section === want) {
      out(words.already(name));
      return 0;
    }
    if (
      section !== undefined &&
      (section === "broken" || sha256(section) !== record?.sha256)
    ) {
      return refuse(words.edited);
    }
    return await run(want, record, args);
  };

  const unshare = async (args: InstructionsArgs = {}): Promise<number> => {
    const section = sectionOf(file);
    if (section === undefined) {
      out(words.alreadyNot(name));
      return 0;
    }
    if (isClaudeFolder(paths, file)) {
      return refuse(messages().copilot.insideClaude(tilde(file)));
    }
    const record = readStore(paths).items[file];
    if (
      section === "broken" ||
      !(args.replace || sha256(section) === record?.sha256)
    ) {
      return refuse(
        section === "broken" ? words.broken(tilde(file)) : words.edited
      );
    }
    return await run(undefined, record, args);
  };

  return { share, unshare };
};
