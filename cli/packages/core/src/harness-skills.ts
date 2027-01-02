// Skills for the coding agents that are turned on (harness-choices.ts), next to Copilot and OpenCode, which have their own
// engines. No code per agent: the table (harnesses.ts) says which skill folder each one reads, and every Claude user
// skill gets one link there. Most read ~/.agents/skills, so one link serves them all; the others get links in their own.
//
// A folder that is itself Claude's skill folder (people link ~/.agents/skills to ~/.claude/skills) needs nothing and is
// never written to. A link that already ends at the same Claude skill counts as shared, whoever made it.
//
// Every write goes through the fix engine (backup set, verify, `agentry fix --undo`). Ownership store
// <config dir>/agentry/skill-links.json: { version: 1, items: { "<link path>": { path, target, sharedAt } } }. Only a link
// recorded there that still has the same target is removed.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { setAside } from "./backups.js";
import {
  claudeShareItems,
  parseShareStore,
  type ShareRecord,
  type ShareStore,
} from "./copilot-share.js";
import { createFix, pathSnapshot } from "./fix.js";
import { type HarnessChoices, readChoices } from "./harness-choices.js";
import { HARNESSES, type Harness } from "./harnesses.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import type { DriftItem } from "./share-drift.js";
import type { DoctorLike, Finding, Fix, FixOptions } from "./types.js";

const RULE = "skill-link";
const words = messages().skillLinks;
const { core, sync } = messages();

/** The two that agentry shares everything with, always on and through their own engines. */
const OWN_ENGINE = ["github-copilot", "opencode"];

/** One skill folder that agents which are on read. */
export interface SkillTarget {
  dir: string;
  /** "agents-skills" for ~/.agents/skills, else the harness id. */
  id: string;
  /** "Codex", "Codex, Cline", "Codex +2": short enough for a sidebar. */
  label: string;
  names: string[];
}

// ---- the folders of a harness ----

const real = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
};

const expander = (paths: Pick<Paths, "home">, env: NodeJS.ProcessEnv) => {
  const config = env.XDG_CONFIG_HOME || join(paths.home, ".config");
  return (path: string): string =>
    path.startsWith("$config/")
      ? join(config, path.slice("$config/".length))
      : join(paths.home, path.slice("~/".length));
};

/** The settings folders of a harness, the first one moved by its variable. */
export const harnessFolders = (
  paths: Pick<Paths, "home">,
  { envFolder, folders }: Harness,
  env: NodeJS.ProcessEnv = process.env
): string[] => {
  const [first, ...rest] = folders.map(expander(paths, env)) as [
    string,
    ...string[],
  ];
  return [(envFolder && env[envFolder]) || first, ...rest];
};

/** A "~" or "$config" path of a harness; one inside its settings folder moves with that folder. */
export const expandHarnessPath = (
  paths: Pick<Paths, "home">,
  harness: Harness,
  path: string,
  env: NodeJS.ProcessEnv = process.env
): string => {
  const expand = expander(paths, env);
  const from = expand(harness.folders[0] as string);
  const at = expand(path);
  return at.startsWith(`${from}/`)
    ? join(
        harnessFolders(paths, harness, env)[0] as string,
        at.slice(from.length)
      )
    : at;
};

/** The skill folders it reads. */
export const harnessSkillDirs = (
  paths: Pick<Paths, "home">,
  harness: Harness,
  env: NodeJS.ProcessEnv = process.env
): string[] =>
  harness.skills.map((dir) => expandHarnessPath(paths, harness, dir, env));

/** Whether turning it on or off means anything: not Claude itself, not one that is always on, not one with nothing to give. */
export const canTurn = (harness: Harness): boolean =>
  harness.skills.length > 0 &&
  !(
    harness.readsClaudeSkills &&
    harness.mcp === undefined &&
    harness.instructions === undefined
  ) &&
  !OWN_ENGINE.includes(harness.id);

// The folder agentry links into for it: the shared one when it reads that, else its own.
export const linkDir = (paths: Paths, harness: Harness): string => {
  const dirs = harnessSkillDirs(paths, harness);
  return dirs.includes(paths.agentsSkillsDir)
    ? paths.agentsSkillsDir
    : (dirs[0] as string);
};

/** The skill folder is Claude's own (through a link), so every skill is there already and nothing may be written. */
export const isClaudeFolder = (paths: Paths, dir: string): boolean => {
  const claude = real(paths.configDir);
  const at = real(dir);
  return at === claude || at.startsWith(claude + sep);
};

export const shortLabel = (names: string[]): string =>
  names.length > 2 ? `${names[0]} +${names.length - 1}` : names.join(", ");

/** The folders that need links for the agents that are on. One whose settings folder is gone needs nothing. */
export const skillTargets = (
  paths: Paths,
  { on }: Pick<HarnessChoices, "on"> = readChoices(paths)
): SkillTarget[] => {
  const byDir = new Map<string, { id: string; names: string[] }>();
  for (const harness of HARNESSES) {
    if (
      !(on.includes(harness.id) && canTurn(harness)) ||
      harness.readsClaudeSkills
    ) {
      continue;
    }
    const dir = linkDir(paths, harness);
    const shared = dir === paths.agentsSkillsDir;
    if (
      isClaudeFolder(paths, dir) ||
      !(shared || harnessFolders(paths, harness).some(existsSync))
    ) {
      continue;
    }
    const entry = byDir.get(dir) ?? {
      id: shared ? "agents-skills" : harness.id,
      names: [],
    };
    entry.names.push(harness.name);
    byDir.set(dir, entry);
  }
  return [...byDir].map(([dir, { id, names }]) => ({
    dir,
    id,
    names,
    label: shortLabel(names),
  }));
};

// ---- what is there ----

export const readSkillLinks = (
  paths: Pick<Paths, "skillLinks">
): ShareStore => {
  try {
    return parseShareStore(readFileSync(paths.skillLinks, "utf8"));
  } catch {
    return parseShareStore(undefined);
  }
};

const lexists = (path: string): boolean =>
  pathSnapshot(path).kind !== "missing";

const recordsIn = (paths: Paths, dir: string): ShareRecord[] =>
  Object.values(readSkillLinks(paths).items)
    .filter(({ path }) => dirname(path) === dir)
    .sort((a, b) => a.path.localeCompare(b.path));

const isOurs = (record: ShareRecord | undefined): boolean => {
  if (record?.target === undefined) {
    return false;
  }
  const snap = pathSnapshot(record.path);
  return snap.kind === "symlink" && snap.linkTarget === record.target;
};

const claudeSkills = (paths: Paths) =>
  claudeShareItems(paths).filter(({ kind }) => kind === "skill");

/** The recorded links in the target's folder against Claude's skills, with the words share-drift.ts uses. */
export const skillLinkDrift = (
  paths: Paths,
  { dir, id }: Pick<SkillTarget, "dir" | "id">
): DriftItem[] =>
  recordsIn(paths, dir).map((record): DriftItem => {
    const name = basename(record.path);
    const base = { target: id, kind: "skill" as const, name };
    const gone = !lexists(join(paths.configDir, "skills", name));
    if (!lexists(record.path)) {
      return gone
        ? { ...base, drift: "gone", idle: true }
        : { ...base, drift: "changed", why: sync.drift.missing };
    }
    if (!isOurs(record)) {
      return gone
        ? { ...base, drift: "gone", why: sync.drift.goneChanged }
        : { ...base, drift: "changed", why: sync.drift.changed };
    }
    if (gone) {
      return { ...base, drift: "gone" };
    }
    return { ...base, drift: existsSync(record.path) ? "ok" : "outdated" };
  });

/** Claude's user skills and whether each is in the target's folder. */
export const skillLinkStates = (
  paths: Paths,
  { dir }: Pick<SkillTarget, "dir">
): {
  kind: "skill";
  name: string;
  state: "shared" | "notShared" | "other";
  why?: string;
}[] => {
  const { items } = readSkillLinks(paths);
  return claudeSkills(paths).map(({ name, source }) => {
    const path = join(dir, name);
    const base = { kind: "skill" as const, name };
    if (!lexists(path)) {
      return { ...base, state: "notShared" };
    }
    return isOurs(items[path]) || real(path) === real(source)
      ? { ...base, state: "shared" }
      : { ...base, state: "other", why: messages().copilot.whyNot.other };
  });
};

// ---- changing it ----

interface LinkArgs {
  dryRun?: boolean;
  name: string;
  path?: string;
  /** unshare only: take away what is there even when agentry did not make it (a copy is kept). */
  replace?: boolean;
  yes?: boolean;
}

export const createSkillLinks = (
  paths: Paths,
  { dir, label }: Pick<SkillTarget, "dir" | "label">,
  { out = console.log, err = console.error, ...fixOptions }: FixOptions = {}
) => {
  const now = fixOptions.now ?? (() => new Date());
  const tilde = (path: string): string =>
    path.startsWith(`${paths.home}/`)
      ? `~${path.slice(paths.home.length)}`
      : path;
  const refuse = (why: string): number => {
    err(core.refused(why));
    return 1;
  };

  // The link change and its record, in one backup set.
  const run = async (
    link: string,
    change: { link: string } | { unlink: string },
    { path, yes = false, dryRun = false }: LinkArgs
  ): Promise<number> => {
    const cwd = resolve(path ?? process.cwd());
    const adding = "link" in change;
    const name = basename(link);
    const done = (): boolean =>
      adding
        ? isOurs(readSkillLinks(paths).items[link])
        : !(lexists(link) || readSkillLinks(paths).items[link]);
    const finding: Finding = {
      id: RULE,
      severity: "info",
      message: words.describe(adding, name, label, link),
      file: link,
    };
    const doctor = (): DoctorLike => ({
      collect: () => ({
        project: { cwd, root: paths.projectRoot(cwd) },
        findings: done() ? [] : [finding],
        errors: [],
      }),
    });
    const fixes: Fix[] = [
      {
        ruleId: RULE,
        file: link,
        describe: () => words.describe(adding, name, label, tilde(link)),
        change,
      },
      {
        ruleId: RULE,
        file: paths.skillLinks,
        createParents: true,
        describe: () =>
          messages().copilot.describeRecord(tilde(paths.skillLinks)),
        apply: (text) => {
          const store = parseShareStore(text);
          if (adding) {
            store.items[link] = {
              path: link,
              target: change.link,
              sharedAt: now().toISOString(),
            };
          } else {
            delete store.items[link];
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

  const share = async (args: LinkArgs): Promise<number> => {
    const source = claudeSkills(paths).find(
      ({ name }) => name === args.name
    )?.source;
    const link = join(dir, args.name);
    if (source === undefined) {
      return refuse(
        messages().copilot.noUserSkill(
          args.name,
          tilde(join(paths.configDir, "skills"))
        )
      );
    }
    if (isClaudeFolder(paths, dir)) {
      return refuse(messages().copilot.insideClaude(tilde(dir)));
    }
    if (lexists(link)) {
      if (real(link) === real(source)) {
        out(words.already(args.name, label));
        return 0;
      }
      return refuse(messages().copilot.taken(tilde(link)));
    }
    return await run(link, { link: real(source) }, args);
  };

  /** Removes the link only when agentry recorded it and it still points where agentry pointed it. */
  const unshare = async (args: LinkArgs): Promise<number> => {
    const link = join(dir, args.name);
    if (!lexists(link)) {
      out(words.alreadyNot(args.name, label));
      return 0;
    }
    const snap = pathSnapshot(link);
    if (args.replace && !isClaudeFolder(paths, dir)) {
      return snap.kind === "symlink"
        ? await run(link, { unlink: snap.linkTarget as string }, args)
        : setAside(paths, link, { out, now, dryRun: args.dryRun });
    }
    const record = readSkillLinks(paths).items[link];
    // The folder may have become a link to Claude's own since: then this "link" is Claude's.
    if (!isOurs(record) || isClaudeFolder(paths, dir)) {
      return refuse(
        record
          ? messages().copilot.changed(tilde(link))
          : messages().copilot.taken(tilde(link))
      );
    }
    return await run(link, { unlink: record?.target as string }, args);
  };

  return { share, unshare };
};
