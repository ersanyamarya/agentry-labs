// Switches groups of rarely used skills (and their agents) on and off, so they are not listed in every session.
// Shelved skills live in <config dir>/skill-shelf/<group>/<skill>/ and a group's agents in <group>/agents/*.md;
// "on" symlinks them into .claude/skills and .claude/agents, "off" removes the links. Project links are added to
// .git/info/exclude so they never show up as untracked files.
// Without global the target is <git root of the current directory>/.claude, with it the config dir.
// promote/demote move a real skill folder between this project and ~/.claude/skills.
// Every write command takes dryRun: it prints the links and exclude lines it would change and writes nothing.

import type { Dirent } from "node:fs";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import type { ReconcileScopeItem } from "./agents-reconcile.js";
import { removedCopyPath, saveRemovedCopy } from "./backups.js";
import { readFrontmatter } from "./frontmatter.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import { descriptionTokens } from "./tokens.js";

export type ShelfKind = "skills" | "agents";

export interface ShelfItem {
  frontmatter?: Record<string, string>;
  kind: ShelfKind;
  name: string;
  source: string;
}

/** A link in a .claude folder that points into the shelf. */
export interface ShelfLink {
  /** The same value as group, under the name the UI uses. */
  bundle: string;
  group: string;
  kind: ShelfKind;
  link: string;
  name: string;
}

/** A link into the shelf whose target is gone. */
export interface BrokenShelfLink {
  kind: ShelfKind;
  link: string;
  name: string;
  target: string;
}

export interface ScopeLinks {
  base: string;
  broken: BrokenShelfLink[];
  links: ShelfLink[];
}

export interface ShelfOptions {
  err?: (text: string) => void;
  now?: () => Date;
  out?: (text: string) => void;
  warn?: (text: string) => void;
}

export interface ShelfFlags {
  dryRun?: boolean;
  global?: boolean;
}

type Command = "on" | "off";
interface Change {
  item: ShelfItem;
  link: string;
}

// A target resolved to a whole group, to one skill (group and skill set), or to an error with an exit code.
interface GroupFound {
  code?: undefined;
  error?: undefined;
  group?: undefined;
  items: ShelfItem[];
  label: string;
  skill?: undefined;
}
interface SkillFound {
  code?: undefined;
  error?: undefined;
  group: string;
  items: ShelfItem[];
  label: string;
  skill: string;
}
interface Failure {
  code: number;
  error: string;
  group?: undefined;
  items?: undefined;
  label?: undefined;
  skill?: undefined;
}
type Resolved = GroupFound | SkillFound | Failure;

const listEntries = (
  dir: string,
  keep: (entry: Dirent) => boolean
): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => !entry.name.startsWith(".") && keep(entry))
        .map((entry) => entry.name)
    : [];

const listDirs = (dir: string): string[] =>
  listEntries(dir, (entry) => entry.isDirectory());

const linkTarget = (path: string): string | undefined => {
  try {
    return lstatSync(path).isSymbolicLink()
      ? resolve(dirname(path), readlinkSync(path))
      : undefined;
  } catch {
    return undefined;
  }
};

// Rename; a move across devices (EXDEV) falls back to copy then delete.
const moveFolder = (from: string, to: string): void => {
  mkdirSync(dirname(to), { recursive: true });
  try {
    renameSync(from, to);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EXDEV") {
      throw error;
    }
    cpSync(from, to, { recursive: true });
    rmSync(from, { recursive: true });
  }
};

const excludeEntry = ({ kind, name }: ShelfItem): string =>
  `.claude/${kind}/${name}`;

// Keeps project links out of `git status` without touching the tracked .gitignore.
const updateExclude = (
  exclude: string | undefined,
  entries: string[],
  add: boolean
): void => {
  if (!exclude) {
    return;
  }
  const lines = existsSync(exclude)
    ? readFileSync(exclude, "utf8").split("\n").filter(Boolean)
    : [];
  const kept = lines.filter((line) => !entries.includes(line));
  mkdirSync(dirname(exclude), { recursive: true });
  writeFileSync(exclude, `${[...kept, ...(add ? entries : [])].join("\n")}\n`);
};

// Each function returns the process exit code.
export const createShelf = (
  paths: Paths,
  {
    out = console.log,
    err = console.error,
    warn = console.warn,
    now = () => new Date(),
  }: ShelfOptions = {}
) => {
  const { shelfDir, configDir } = paths;
  const words = messages().core.shelf;

  // A group's skills are its folders (except agents/); its agents are the .md files in agents/.
  const groupItems = (name: string): ShelfItem[] => [
    ...listDirs(join(shelfDir, name))
      .filter((skill) => skill !== "agents")
      .map((skill): ShelfItem => {
        const source = join(shelfDir, name, skill);
        const frontmatter = readFrontmatter(join(source, "SKILL.md"));
        return {
          kind: "skills",
          name: skill,
          ...(Object.keys(frontmatter).length > 0 ? { frontmatter } : {}),
          source,
        };
      }),
    ...listEntries(
      join(shelfDir, name, "agents"),
      (entry) => entry.isFile() && entry.name.endsWith(".md")
    ).map(
      (agent): ShelfItem => ({
        kind: "agents",
        name: agent,
        source: join(shelfDir, name, "agents", agent),
      })
    ),
  ];

  // Description tokens a group adds to every session once it is on.
  const itemTokens = ({ kind, source }: ShelfItem): number =>
    descriptionTokens(kind === "skills" ? join(source, "SKILL.md") : source);
  const groupCost = (name: string): number =>
    groupItems(name).reduce((total, item) => total + itemTokens(item), 0);

  const linkedCount = (base: string, name: string): number =>
    groupItems(name).filter(
      ({ kind, name: item, source }) =>
        linkTarget(join(base, kind, item)) === source
    ).length;

  const groupState = (name: string, projectBase: string): string =>
    linkedCount(configDir, name) > 0
      ? "on (global)"
      : linkedCount(projectBase, name) > 0
        ? "on (this project)"
        : "off";

  const list = (): number => {
    const projectBase = join(paths.projectRoot(), ".claude");
    for (const name of listDirs(shelfDir)) {
      const items = groupItems(name);
      const skills = items.filter(({ kind }) => kind === "skills");
      const agents = items.filter(({ kind }) => kind === "agents");
      const agentNote =
        agents.length > 0 ? words.agentCount(agents.length) : "";
      out(
        words.listLine(
          name,
          skills.length,
          agentNote,
          groupCost(name),
          groupState(name, projectBase)
        )
      );
      out(`  ${items.map(({ name: item }) => item).join(", ")}`);
    }
    return 0;
  };

  // What `list` prints, as data (for the UI): every group with its cost, state and items, and where each item is linked.
  const groups = () => {
    const projectBase = join(paths.projectRoot(), ".claude");
    const linked = (base: string, { kind, name, source }: ShelfItem): boolean =>
      linkTarget(join(base, kind, name)) === source;
    return listDirs(shelfDir).map((name) => ({
      name,
      tokens: groupCost(name),
      state: groupState(name, projectBase),
      items: groupItems(name).map((item) => ({
        ...item,
        tokens: itemTokens(item),
        project: linked(projectBase, item),
        global: linked(configDir, item),
      })),
    }));
  };

  const skillGroups = (skill: string): string[] =>
    listDirs(shelfDir).filter(
      (group) =>
        skill !== "agents" && listDirs(join(shelfDir, group)).includes(skill)
    );

  // A target is a group, "group/skill", or a skill name unique across groups.
  // Returns { items, label } or { error, code }.
  const resolveTarget = (target: string): Resolved => {
    const noGroup: Failure = {
      error: words.noGroup(target, shelfDir, listDirs(shelfDir).join(", ")),
      code: 1,
    };
    if (listDirs(shelfDir).includes(target)) {
      const items = groupItems(target);
      return items.length > 0 ? { items, label: target } : noGroup;
    }
    const slash = target.indexOf("/");
    const [group, skill]: [string | undefined, string] =
      slash === -1
        ? [undefined, target]
        : [target.slice(0, slash), target.slice(slash + 1)];
    // biome-ignore lint/suspicious/noShadow: the inner name is local to this callback
    const groups =
      group === undefined
        ? skillGroups(skill)
        : skillGroups(skill).filter((name) => name === group);
    if (groups.length === 0) {
      return group === undefined
        ? noGroup
        : {
            error: words.noSkillInGroup(skill, group, shelfDir),
            code: 1,
          };
    }
    if (groups.length > 1) {
      return {
        error: words.severalGroups(
          skill,
          groups.map((name) => `${name}/${skill}`).join(", ")
        ),
        code: 2,
      };
    }
    return {
      items: [
        {
          kind: "skills",
          name: skill,
          source: join(shelfDir, groups[0], skill),
        },
      ],
      label: `${groups[0]}/${skill}`,
      group: groups[0],
      skill,
    };
  };

  // The links `command` would change for these items in `base`; warns about names that are taken by real files.
  const planChanges = (
    command: Command,
    items: ShelfItem[],
    base: string
  ): Change[] =>
    items.flatMap((item) => {
      const link = join(base, item.kind, item.name);
      const current = linkTarget(link);
      if (command === "off") {
        return current === item.source ? [{ item, link }] : [];
      }
      if (current === item.source) {
        return [];
      }
      if (existsSync(link) || current) {
        warn(words.skipTaken(item.name, link));
        return [];
      }
      return [{ item, link }];
    });

  const applyChanges = (command: Command, changes: Change[]): void => {
    for (const { item, link } of changes) {
      if (command === "on") {
        mkdirSync(dirname(link), { recursive: true });
        symlinkSync(item.source, link, item.kind === "skills" ? "dir" : "file");
      } else {
        rmSync(link);
      }
    }
  };

  // Prints the links and exclude lines a dry run would change.
  const describeChanges = (
    command: Command,
    changes: Change[],
    exclude: string | undefined
  ): void => {
    for (const { item, link } of changes) {
      out(
        `  ${command === "on" ? words.linkLine(link, item.source) : words.unlinkLine(link)}`
      );
    }
    if (exclude && changes.length > 0) {
      for (const { item } of changes) {
        out(
          `  ${words.excludeLine(command === "on" ? "+" : "-", excludeEntry(item))}`
        );
      }
    }
  };

  // Applies one command to items in one scope and keeps the exclude file in step. A dry run writes nothing.
  const change = (
    command: Command,
    items: ShelfItem[],
    base: string,
    { exclude, dryRun }: { exclude: string | undefined; dryRun: boolean }
  ): Change[] => {
    const changes = planChanges(command, items, base);
    if (!dryRun) {
      applyChanges(command, changes);
      if (changes.length > 0) {
        updateExclude(
          exclude,
          changes.map(({ item }) => excludeEntry(item)),
          command === "on"
        );
      }
    }
    return changes;
  };

  const toggle = (
    command: Command,
    targets: string[],
    { global = false, dryRun = false }: ShelfFlags = {}
  ): number => {
    const resolved = targets.map(resolveTarget);
    const failed = resolved.filter((one): one is Failure => Boolean(one.error));
    if (failed.length > 0) {
      // biome-ignore lint/suspicious/useIterableCallbackReturn: the callback is a side effect and its return value is unused by forEach
      // biome-ignore lint/complexity/noForEach: forEach with a simple side-effect callback; same behaviour as for-of
      failed.forEach(({ error }) => err(error));
      return Math.max(...failed.map(({ code }) => code));
    }

    const root = global ? undefined : paths.projectRoot();
    const base = root === undefined ? configDir : join(root, ".claude");
    const exclude = root && paths.excludeFile(root);

    for (const { items, label } of resolved.filter(
      (one): one is GroupFound | SkillFound => !one.error
    )) {
      const changes = change(command, items, base, { exclude, dryRun });
      out(
        words.changed(
          label,
          command,
          base,
          changes.length,
          items.length,
          dryRun
        )
      );
      if (dryRun) {
        describeChanges(command, changes, exclude);
      }
    }
    return 0;
  };

  const offAll = ({
    global = false,
    dryRun = false,
  }: ShelfFlags = {}): number => {
    const root = global ? undefined : paths.projectRoot();
    const base = root === undefined ? configDir : join(root, ".claude");
    const exclude = root && paths.excludeFile(root);
    const { links, broken } = scopeLinks(base);
    const items = [...links, ...broken].map(({ kind, name, link }) => ({
      kind,
      name,
      source: linkTarget(link) as string,
    })); // both are symlinks, so there is a target

    const changes = change("off", items, base, { exclude, dryRun });
    out(words.allOff(base, changes.length, items.length, dryRun));
    if (dryRun) {
      describeChanges("off", changes, exclude);
    }
    return 0;
  };

  // Shelf links found in one .claude folder; a link into the shelf whose target is gone is broken.
  const scopeLinks = (base: string): ScopeLinks => {
    const links: ShelfLink[] = [];
    const broken: BrokenShelfLink[] = [];
    for (const kind of ["skills", "agents"] as const) {
      const dir = join(base, kind);
      for (const name of listEntries(dir, (entry) => entry.isSymbolicLink())) {
        const link = join(dir, name);
        const target = linkTarget(link);
        if (!target?.startsWith(shelfDir + sep)) {
          continue;
        }
        if (existsSync(target)) {
          const [group] = relative(shelfDir, target).split(sep);
          links.push({
            bundle: group,
            group,
            kind,
            name,
            link,
          });
        } else {
          broken.push({ kind, name, link, target });
        }
      }
    }
    return { base, links, broken };
  };

  const getStatus = () => {
    const projectBase = join(paths.projectRoot(), ".claude");
    return {
      shelf: shelfDir,
      groups: listDirs(shelfDir).map((name) => ({
        name,
        state: groupState(name, projectBase),
      })),
      project: scopeLinks(projectBase),
      global: scopeLinks(configDir),
    };
  };

  const status = ({ json = false }: { json?: boolean } = {}): number => {
    const result = getStatus();
    if (json) {
      // version: the 1.0 contract number shared with status, doctor, scan and sync (cli/README.md).
      out(JSON.stringify({ version: 1, ...result }, null, 2));
      return 0;
    }
    for (const { name, state } of result.groups) {
      out(words.statusLine(name, state));
    }
    for (const scope of ["project", "global"] as const) {
      const { base, links, broken } = result[scope];
      out(words.scopeHeading(scope, base));
      if (links.length === 0 && broken.length === 0) {
        out(words.nothingFromShelf);
      }
      for (const { group, kind, name } of links) {
        out(words.itemLine(group, name, kind === "agents"));
      }
      for (const { kind, name, target } of broken) {
        out(words.brokenLine(kind, name, target));
      }
    }
    return 0;
  };

  // Links (working or broken) from any scope status shows that point at this shelved skill.
  const linksTo = (
    group: string,
    skill: string
  ): (ShelfLink | BrokenShelfLink)[] => {
    const { project, global } = getStatus();
    const source = join(shelfDir, group, skill);
    return [project, global].flatMap(({ links, broken }) => [
      ...links.filter(
        ({ kind, link }) => kind === "skills" && linkTarget(link) === source
      ),
      ...broken.filter(
        ({ kind, target }) => kind === "skills" && target === source
      ),
    ]);
  };

  const shelve = (
    skill: string,
    group: string,
    {
      dryRun = false,
      project: inProject = false,
    }: { dryRun?: boolean; project?: boolean } = {}
  ): number => {
    // With project: the skill folder is <project>/.claude/skills/<skill> instead of ~/.claude/skills/<skill>.
    const skillsDir = inProject
      ? join(paths.projectRoot(), ".claude", "skills")
      : join(configDir, "skills");
    const from = join(skillsDir, skill);
    const to = join(shelfDir, group, skill);
    if (
      inProject &&
      resolve(skillsDir) === resolve(join(configDir, "skills"))
    ) {
      err(words.noProjectScope(configDir));
      return 1;
    }
    if (!listDirs(skillsDir).includes(skill)) {
      err(words.notSkillFolder(from));
      return 1;
    }
    if (skill === "agents" || group.includes("/") || group.startsWith(".")) {
      err(words.cannotShelve(skill, group));
      return 1;
    }
    if (existsSync(to)) {
      err(words.alreadyExists(to));
      return 1;
    }
    const { project, global } = getStatus();
    const links = [project, global]
      .flatMap(({ links: ok, broken }) => [...ok, ...broken])
      .filter(({ kind, name }) => kind === "skills" && name === skill);
    if (links.length > 0) {
      err(words.linkNamed(skill, links.map(({ link }) => link).join(", ")));
      return 1;
    }
    if (dryRun) {
      out(words.wouldShelve(skill, group, from, to));
      return 0;
    }
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
    out(words.shelved(skill, group));
    return 0;
  };

  const unshelve = (
    target: string,
    { dryRun = false }: { dryRun?: boolean } = {}
  ): number => {
    const resolved = resolveTarget(target);
    if (resolved.error) {
      err(resolved.error);
      return resolved.code;
    }
    if (!resolved.skill) {
      err(words.unshelveNeedsSkill(target));
      return 2;
    }
    const to = join(configDir, "skills", resolved.skill);
    if (existsSync(to) || linkTarget(to)) {
      err(words.alreadyExists(to));
      return 1;
    }
    const links = linksTo(resolved.group, resolved.skill);
    if (links.length > 0) {
      err(
        words.stillLinked(
          resolved.label,
          links.map(({ link }) => link).join(", ")
        )
      );
      return 1;
    }
    if (dryRun) {
      out(
        words.wouldUnshelve(
          resolved.label,
          dirname(to),
          join(shelfDir, resolved.group, resolved.skill),
          to
        )
      );
      return 0;
    }
    mkdirSync(dirname(to), { recursive: true });
    renameSync(join(shelfDir, resolved.group, resolved.skill), to);
    out(words.unshelved(resolved.label, dirname(to)));
    return 0;
  };

  // promote: <project>/.claude/skills/<skill> → ~/.claude/skills (every project); demote: the reverse. Real folders only
  // (a link belongs to the shelf), never overwrites, no copy kept: it is a move.
  const scopeMove = (
    direction: "promote" | "demote",
    skill: string,
    { dryRun = false }: { dryRun?: boolean } = {}
  ): number => {
    const promote = direction === "promote";
    const projectDir = join(paths.projectRoot(), ".claude", "skills");
    const globalDir = join(configDir, "skills");
    const [fromDir, toDir] = promote
      ? [projectDir, globalDir]
      : [globalDir, projectDir];
    const [from, to] = [join(fromDir, skill), join(toDir, skill)];
    const [fromName, toName] = promote
      ? ["project", "global"]
      : ["global", "project"];
    if (
      !skill ||
      skill.includes("/") ||
      skill.startsWith(".") ||
      skill === "agents"
    ) {
      err(words.badSkillName(skill));
      return 2;
    }
    if (resolve(projectDir) === resolve(globalDir)) {
      err(words.noProjectScopeToMove(dirname(globalDir)));
      return 1;
    }
    if (linkTarget(from)) {
      err(words.isLink(from, fromName));
      return 1;
    }
    if (!listDirs(fromDir).includes(skill)) {
      err(words.noScopeFolder(fromName, skill, fromDir));
      return 1;
    }
    if (existsSync(to) || linkTarget(to)) {
      err(words.alreadyExists(to));
      return 1;
    }
    if (dryRun) {
      out(words.wouldMove(direction, skill, from, to));
      return 0;
    }
    moveFolder(from, to);
    out(words.moved(direction, skill, toName, to));
    return 0;
  };

  // Deletes a shelved skill (group/skill or a unique name) or a real skill folder in ~/.claude/skills, after copying it to
  // <backups>/removed/<time>/. Refuses while a shelf link still points at it. Restore by moving the copy back.
  // With project: deletes the real folder <project>/.claude/skills/<skill> instead (a link there belongs to the shelf; turn it off).
  // With backup false no copy is kept. meta.json next to the copy records the original folder for `agentry backups restore`.
  const remove = (
    target: string,
    {
      dryRun = false,
      project = false,
      backup = true,
    }: { dryRun?: boolean; project?: boolean; backup?: boolean } = {}
  ): number => {
    const resolved: Resolved = project
      ? { error: "", code: 1 }
      : resolveTarget(target);
    const globalFolder = join(configDir, "skills", target);
    const projectFolder = join(
      paths.projectRoot(),
      ".claude",
      "skills",
      target
    );
    let from: string;
    let label: string;
    if (project) {
      if (!existsSync(projectFolder) || target.includes("/")) {
        err(words.noSkillFolder(target, dirname(projectFolder)));
        return 1;
      }
      if (lstatSync(projectFolder).isSymbolicLink()) {
        err(words.isShelfLink(target));
        return 1;
      }
      from = projectFolder;
      label = `${target} (project)`;
    } else if (!resolved.error && resolved.skill) {
      const links = linksTo(resolved.group, resolved.skill);
      if (links.length > 0) {
        err(
          words.stillLinked(
            resolved.label,
            links.map(({ link }) => link).join(", ")
          )
        );
        return 1;
      }
      from = join(shelfDir, resolved.group, resolved.skill);
      ({ label } = resolved);
    } else if (!resolved.error) {
      err(words.removeNeedsSkill(target));
      return 2;
    } else if (
      target !== "agents" &&
      listDirs(join(configDir, "skills")).includes(target)
    ) {
      from = globalFolder;
      label = `${target} (global)`;
    } else {
      err(resolved.error);
      return resolved.code;
    }
    const to = removedCopyPath(paths, now, label);
    if (dryRun) {
      out(words.wouldRemove(label, from, backup, to));
      return 0;
    }
    if (backup) {
      saveRemovedCopy({ from, to, label, now });
    }
    rmSync(from, { recursive: true });
    const groupDir = dirname(from);
    if (dirname(groupDir) === shelfDir && readdirSync(groupDir).length === 0) {
      rmSync(groupDir, { recursive: true });
    }
    out(words.removed(label, backup, to));
    return 0;
  };

  // The Claude user items a shelf action changes, for agents-reconcile. Only user scope counts: on/off with `global`
  // (a library skill or agent linked into or out of ~/.claude), shelve and demote take a skill out of ~/.claude/skills,
  // unshelve and promote put one there, remove deletes it.
  const scopeFor = (
    action:
      | "on"
      | "off"
      | "offAll"
      | "shelve"
      | "unshelve"
      | "promote"
      | "demote"
      | "remove",
    targets: string[],
    { global = false }: { global?: boolean } = {}
  ): ReconcileScopeItem[] => {
    const skill = (name: string, after: "present" | "absent") => [
      { kind: "skill" as const, name, after },
    ];
    if (action === "shelve" || action === "demote") {
      return skill(targets[0], "absent");
    }
    if (action === "promote") {
      return skill(targets[0], "present");
    }
    if (action === "unshelve" || action === "remove") {
      const resolved = resolveTarget(targets[0]);
      const name = resolved.skill ?? targets[0].split("/").at(-1) ?? targets[0];
      return skill(name, action === "remove" ? "absent" : "present");
    }
    if (!global) {
      return [];
    }
    let items: ShelfItem[];
    if (action === "offAll") {
      items = [
        ...scopeLinks(configDir).links,
        ...scopeLinks(configDir).broken,
      ].map(({ kind, name, link }) => ({
        kind,
        name,
        source: linkTarget(link) ?? "",
      }));
    } else {
      items = targets.map(resolveTarget).flatMap((one) => one.items ?? []);
    }
    return items.flatMap((item) => {
      const link = join(configDir, item.kind, item.name);
      const current = linkTarget(link);
      const changes =
        action === "on"
          ? current === undefined && !existsSync(link)
          : current === item.source;
      return changes
        ? [
            {
              kind:
                item.kind === "skills"
                  ? ("skill" as const)
                  : ("agent" as const),
              name: item.name,
              after:
                action === "on" ? ("present" as const) : ("absent" as const),
            },
          ]
        : [];
    });
  };

  return {
    list,
    groups,
    scopeFor,
    remove,
    status,
    shelve,
    unshelve,
    promote: (skill: string, options?: { dryRun?: boolean }) =>
      scopeMove("promote", skill, options),
    demote: (skill: string, options?: { dryRun?: boolean }) =>
      scopeMove("demote", skill, options),
    on: (targets: string[], options?: ShelfFlags) =>
      toggle("on", targets, options),
    off: (targets: string[], options?: ShelfFlags) =>
      toggle("off", targets, options),
    offAll,
  };
};
