// Make every present agent (GitHub Copilot, OpenCode, and those turned on with `agentry harness on`) match Claude's user items for a scope. Claude stays the source of
// truth; the two share engines (createCopilotShare, createOpenCodeShare) do every write, unchanged, through their own
// fix-engine runs (backup set, verify, `agentry fix --undo`). Design: docs/decisions.md ("agentry: one action, every agent").
//
// Per Claude user item, for each present agent (its folder exists; Copilot need not be signed in):
//   recorded in the agent's share store (copilot-shares.json, opencode-shares.json), from share-drift.ts:
//     changed               -> left alone, reported (edited outside agentry)
//     gone                  -> unshare
//     outdated              -> unshare, then share again ("refresh")
//     ok                    -> nothing
//   not recorded, from the state functions:
//     notShared (repoWins)  -> share
//     other, setup          -> left alone, reported (agentry did not write it, or setup owns it)
// A Copilot skill or agent link also counts as gone when ~/.claude/skills/<name> (or agents/<name>.md) is gone, even if
// the library folder it points at is still there: turning a skill off for Claude turns it off for Copilot too.
// OpenCode gets nothing for skills: it reads ~/.claude/skills itself. The other coding agents that are on get skills only,
// as links (harness-skills.ts).
//
// Every step is tried first as an engine dry run with its output captured; a refusal (a secret in command/url, a model
// alias, a repo agent of the same name, a copy agentry did not write) becomes a "skipped" note, never an exit 1. Only a
// write that fails in apply() exits 1.
//
// `after` in a scope item: what the mutation leaves behind. plan() trusts it where disk disagrees on whether the Claude
// item exists (a dry run, before the Claude change); such a share cannot be tried yet, so it is planned unchecked.
// apply() always plans again from disk, because by then the Claude change has happened.

import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  claudeUserServers,
  entryHash,
  mcpConfigPath,
  readMcpServers,
  translateMcp,
} from "./copilot-mcp.js";
import {
  createCopilotShare,
  diskState,
  readSetupOwned,
  readShareStore,
  type ShareKind,
  sharePath,
  shareState,
} from "./copilot-share.js";
import { loadSets } from "./fix-undo.js";
import { readChoices, writeChoices } from "./harness-choices.js";
import {
  claudeInstructions,
  createInstructions,
  instructionsDrift,
  instructionsStates,
  instructionsTargets,
} from "./harness-instructions.js";
import {
  createHarnessMcp,
  harnessMcpDrift,
  harnessMcpRefusal,
  harnessMcpStates,
  hasHarnessMcp,
  mcpTargets,
  sameHarnessMcp,
} from "./harness-mcp.js";
import {
  createSkillLinks,
  shortLabel,
  skillLinkDrift,
  skillLinkStates,
  skillTargets,
} from "./harness-skills.js";
import { readParkedStore } from "./mcp-toggle.js";
import { messages } from "./messages.js";
import { translateOpenCodeAgent } from "./opencode-agents.js";
import {
  findEntry,
  opencodeConfigFile,
  readOpenCodeConfig,
  translateOpenCodeMcp,
} from "./opencode-mcp.js";
import {
  createOpenCodeShare,
  opencodeAgentStates,
  opencodeMcpStates,
  opencodeRuleStates,
} from "./opencode-share.js";
import type { Paths } from "./paths.js";
import {
  type AnyDriftItem,
  copilotDrift,
  type DriftState,
  opencodeDrift,
} from "./share-drift.js";
import type { FixOptions } from "./types.js";

const { reconcile: words, copilot, opencode, core } = messages();

/** "copilot", "opencode", or the id of a skill folder that agents which are on read (harness-skills.ts). */
export type ReconcileAgent = string;
/** "instructions": Claude's CLAUDE.md and rules as one section in an agent's own file (harness-instructions.ts). */
export type ReconcileKind = ShareKind | "instructions";

/** One item a mutation touched, and whether the Claude item exists after it. */
export interface ReconcileScopeItem {
  after: "present" | "absent";
  kind: ReconcileKind;
  name: string;
}

export type ReconcileScope = ReconcileScopeItem[] | "all";

export interface ReconcileStep {
  action: "share" | "unshare" | "refresh";
  agent: ReconcileAgent;
  /** False when the step came from an `after` hint and could not be tried yet (the Claude item is not on disk). */
  checked: boolean;
  /** The recorded share's drift; undefined for a new share. */
  drift?: DriftState;
  kind: ReconcileKind;
  name: string;
  /** The agent's name for people. */
  title: string;
  verb: keyof typeof words.verbs;
}

export interface ReconcileNote {
  agent: ReconcileAgent;
  drift?: DriftState;
  kind: ReconcileKind;
  name: string;
  /** left: not agentry's to change (changed, other, setup). skipped: the engine refuses the step. */
  reason: "left" | "skipped";
  /** Setup put it there on purpose, so it is not a difference to decide about. */
  setup?: boolean;
  title: string;
  why: string;
}

export interface ReconcilePlan {
  /** Present agents only, Copilot first. */
  agents: {
    agent: ReconcileAgent;
    notes: ReconcileNote[];
    steps: ReconcileStep[];
  }[];
  scope: ReconcileScope;
}

export interface ReconcileOptions extends FixOptions {
  /** The folder the engines run for (their fix-engine cwd, repo-wins checks); default process.cwd(). */
  path?: string;
}

export interface ReconcileApplyArgs {
  dryRun?: boolean;
  /** Called after each step is applied, with the engine's exit code. */
  onStep?: (step: ReconcileStep, code: number) => void;
  /** Where one agent's engine output and failure line go (default: the options' out and err); `sync --json` collects it. */
  sink?: (agent: ReconcileAgent) => {
    err: (text: string) => void;
    out: (text: string) => void;
  };
  yes?: boolean;
}

interface ItemState {
  kind: ReconcileKind;
  name: string;
  state: "shared" | "notShared" | "other" | "setup";
  why?: string;
}

/** What the rest of this file needs to know about one agent; the only place that tells them apart. */
interface Target {
  drift: () => AnyDriftItem[];
  /** An MCP server of this name is there, whoever put it there: "setup" when setup did. */
  hasMcp: (name: string) => boolean | "setup";
  id: ReconcileAgent;
  kinds: ReconcileKind[];
  /** Short name, for one line in a message. */
  label: string;
  /** Skills are links there. */
  linksSkills: boolean;
  /** Why the engine would refuse to share an item, read without running it. */
  refusal: (kind: ReconcileKind, name: string) => string | undefined;
  /** What is there says the same as Claude's, whoever put it there: nothing to report. */
  same: (kind: ReconcileKind, name: string) => boolean;
  /** The Claude user items its store does not list, with their state (other and setup carry a why). */
  states: () => ItemState[];
  /** Where a new share would go is not free, for an item that is not on disk yet. */
  taken: (kind: ReconcileKind, name: string) => string | undefined;
  title: string;
  /** Kinds agentry writes as a file, not as an entry in one. */
  writes: ReconcileKind[];
}

/** The agents present for these paths, Copilot first, then OpenCode, then the skill folders. */
const targetsOf = (paths: Paths, cwd: string): Target[] => [
  ...(existsSync(paths.copilotDir)
    ? [
        {
          id: "copilot",
          label: words.agents.copilot,
          title: words.agents.copilot,
          kinds: ["skill", "agent", "rule", "mcp"] as ReconcileKind[],
          linksSkills: true,
          writes: ["rule", "agent"] as ReconcileKind[],
          same: (kind: ReconcileKind, name: string) =>
            kind === "skill"
              ? sameSkill(paths, name, sharePath(paths, "skill", name))
              : kind === "mcp" &&
                sameEntry(
                  translateMcp(name, claudeUserServers(paths)[name]),
                  copilotEntry(paths, name)
                ),
          drift: () => copilotDrift(paths),
          hasMcp: (name: string) =>
            copilotEntry(paths, name) !== undefined &&
            (readSetupOwned(paths).copilotMcp.has(name) ? "setup" : true),
          states: () => copilotStates(paths, cwd),
          taken: (kind: ReconcileKind, name: string) =>
            copilotTaken(paths, kind as ShareKind, name),
          refusal: (kind: ReconcileKind, name: string) =>
            createCopilotShare(paths).shareChange(kind as ShareKind, name, cwd)
              .error,
        },
      ]
    : []),
  ...(existsSync(paths.opencodeDir)
    ? [
        {
          id: "opencode",
          label: words.agents.opencode,
          title: words.agents.opencode,
          // OpenCode reads ~/.claude/skills itself.
          kinds: ["agent", "rule", "mcp"] as ReconcileKind[],
          linksSkills: false,
          writes: ["agent"] as ReconcileKind[],
          same: (kind: ReconcileKind, name: string) =>
            kind === "mcp" &&
            sameEntry(
              translateOpenCodeMcp(name, claudeUserServers(paths)[name]),
              findEntry(
                readOpenCodeConfig(opencodeConfigFile(paths)).json,
                name
              )?.entry
            ),
          drift: () => opencodeDrift(paths),
          hasMcp: (name: string) =>
            findEntry(
              readOpenCodeConfig(opencodeConfigFile(paths)).json,
              name
            ) !== undefined &&
            (readSetupOwned(paths).opencodeMcp.has(name) ? "setup" : true),
          states: () => opencodeStates(paths, cwd),
          taken: () => undefined,
          refusal: (kind: ReconcileKind, name: string) =>
            opencodeRefusal(paths, kind, name),
        },
      ]
    : []),
  ...skillTargets(paths).map((target) => ({
    id: target.id,
    label: target.label,
    title: target.names.join(", "),
    kinds: ["skill"] as ReconcileKind[],
    linksSkills: true,
    writes: [],
    same: (_kind: ReconcileKind, name: string) =>
      sameSkill(paths, name, join(target.dir, name)),
    drift: () => skillLinkDrift(paths, target),
    hasMcp: () => false,
    states: () => skillLinkStates(paths, target),
    taken: (_kind: ReconcileKind, name: string) =>
      lexists(join(target.dir, name)) ? copilot.whyNot.other : undefined,
    refusal: () => undefined,
  })),
  ...instructionsTargets(paths).map((target) => ({
    id: target.id,
    label: target.name,
    title: target.name,
    kinds: ["instructions"] as ReconcileKind[],
    linksSkills: false,
    writes: ["instructions"] as ReconcileKind[],
    same: () => false,
    drift: () => instructionsDrift(paths, target),
    hasMcp: () => false,
    states: () => instructionsStates(paths, target),
    taken: () => undefined,
    refusal: () => undefined,
  })),
  ...mcpTargets(paths).map((target) => ({
    id: target.id,
    label: target.name,
    title: target.name,
    kinds: ["mcp"] as ReconcileKind[],
    linksSkills: false,
    writes: [],
    same: (_kind: ReconcileKind, name: string) =>
      sameHarnessMcp(paths, target, name),
    drift: () => harnessMcpDrift(paths, target),
    hasMcp: (name: string) => hasHarnessMcp(target, name),
    states: () => harnessMcpStates(paths, target),
    taken: () => undefined,
    refusal: (_kind: ReconcileKind, name: string) =>
      harnessMcpRefusal(paths, target, name),
  })),
];

const copilotEntry = (paths: Paths, name: string): unknown => {
  const read = readMcpServers(mcpConfigPath(paths));
  return read.error === undefined ? read.servers[name] : undefined;
};

/** The servers `agentry mcp disable` took out of Claude, without one that is back in it. */
const parkedServers = (paths: Paths): string[] => {
  const claude = claudeUserServers(paths);
  return Object.keys(readParkedStore(paths).servers).filter(
    (name) => !Object.hasOwn(claude, name)
  );
};

const sameEntry = (
  made: { entry: unknown } | { error: string },
  there: unknown
): boolean =>
  "entry" in made &&
  there !== undefined &&
  entryHash(made.entry) === entryHash(there);

// Two skill folders with the same files and bytes. Finder's .DS_Store does not count.
const sameTree = (a: string, b: string): boolean => {
  try {
    const [left, right] = [statSync(a), statSync(b)];
    if (left.isFile() && right.isFile()) {
      return (
        left.size === right.size && readFileSync(a).equals(readFileSync(b))
      );
    }
    if (!(left.isDirectory() && right.isDirectory())) {
      return false;
    }
    const names = (dir: string) =>
      readdirSync(dir)
        .filter((name) => name !== ".DS_Store")
        .sort();
    const mine = names(a);
    return (
      mine.join("\0") === names(b).join("\0") &&
      mine.every((name) => sameTree(join(a, name), join(b, name)))
    );
  } catch {
    return false;
  }
};
const sameSkill = (paths: Paths, name: string, there: string): boolean =>
  sameTree(join(paths.configDir, "skills", name), there);

const opencodeRefusal = (
  paths: Paths,
  kind: ReconcileKind,
  name: string
): string | undefined => {
  if (kind === "mcp") {
    const made = translateOpenCodeMcp(name, claudeUserServers(paths)[name]);
    return "error" in made ? made.error : undefined;
  }
  if (kind === "agent") {
    const file = join(paths.configDir, "agents", `${name}.md`);
    if (existsSync(file)) {
      const made = translateOpenCodeAgent(name, readFileSync(file, "utf8"));
      return "error" in made ? made.error : undefined;
    }
  }
  return undefined;
};

// Whether the place a new Copilot share would go is taken, for an item that is not on disk yet (a hinted share).
const copilotTaken = (
  paths: Paths,
  kind: ShareKind,
  name: string
): string | undefined => {
  if (kind === "mcp") {
    return undefined; // the engine checks the MCP entry at apply
  }
  const state = diskState(
    { kind, name, path: sharePath(paths, kind, name) },
    readShareStore(paths),
    readSetupOwned(paths).files
  );
  return state === "setup"
    ? copilot.whyNot.setup
    : state === "notShared"
      ? undefined
      : copilot.whyNot.other;
};
/** A scope item with this name stands for every Claude user item of its kind (used for ~/.claude.json: every MCP server). */
export const ANY_NAME = "*";
const MCP_ITEM = /^(?:[^/]*:)?mcp\/(.+)$/;
const KIND_ORDER: ReconcileKind[] = [
  "skill",
  "agent",
  "rule",
  "instructions",
  "mcp",
];

const defaultConfirm = async (question: string): Promise<boolean> => {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return /^y(es)?$/i.test((await prompt.question(question)).trim());
  } finally {
    prompt.close();
  }
};

const lexists = (file: string): boolean => {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
};

const keyOf = (kind: ReconcileKind, name: string): string => `${kind}:${name}`;
/** How an item is written in the list of kept ones and on the command line: "copilot:mcp/browse". */
export const keepKey = (
  agent: ReconcileAgent,
  kind: ReconcileKind,
  name: string
): string => `${agent}:${kind}/${name}`;
// What setup.sh added is where it should be; it is told by the reason the state functions give.
const isSetups = (why: string | undefined): boolean =>
  why === copilot.whyNot.setup || why === opencode.whyNot.setupRule;
const itemId = (kind: ReconcileKind, name: string): string => `${kind}/${name}`;

/** The words for a step: "Copilot: link skill x", "OpenCode: add MCP server y". */
const stepLine = (step: ReconcileStep): string =>
  words.step(
    step.title,
    words.verbs[step.verb],
    words.kinds[step.kind],
    step.name
  );

const verbOf = (
  { linksSkills, writes }: Target,
  action: ReconcileStep["action"],
  kind: ReconcileKind
): ReconcileStep["verb"] => {
  const link = linksSkills && kind === "skill";
  if (action === "refresh") {
    return "refresh";
  }
  if (action === "unshare") {
    return link ? "unlink" : "remove";
  }
  return link ? "link" : writes.includes(kind) ? "write" : "add";
};

const noteLine = (note: ReconcileNote): string =>
  (note.reason === "left" ? words.left : words.skipped)(
    note.title,
    itemId(note.kind, note.name),
    note.why
  );

/** The agent lines of a plan, steps then notes, per agent. Empty when nothing would change or be reported. */
export const previewLines = (plan: ReconcilePlan): string[] =>
  plan.agents.flatMap(({ steps, notes }) => [
    ...steps.map(stepLine),
    ...notes.map(noteLine),
  ]);

const copilotStates = (paths: Paths, cwd: string): ItemState[] =>
  shareState(paths, cwd).map((item) => ({
    kind: item.kind,
    name: item.name,
    state: item.state === "repoWins" ? "notShared" : item.state,
    ...(item.state === "other" && { why: copilot.whyNot.other }),
    ...(item.state === "setup" && { why: copilot.whyNot.setup }),
  }));

const opencodeStates = (paths: Paths, cwd: string): ItemState[] =>
  [
    ...opencodeAgentStates(paths, cwd).map((item) => ({
      ...item,
      kind: "agent" as const,
    })),
    ...opencodeRuleStates(paths).map((item) => ({
      ...item,
      kind: "rule" as const,
    })),
    ...opencodeMcpStates(paths).map((item) => ({
      ...item,
      kind: "mcp" as const,
    })),
  ].map((item) =>
    item.state === "other"
      ? { ...item, why: item.why ?? opencode.whyNot.other }
      : item
  );

export const createReconcile = (
  paths: Paths,
  {
    path,
    origin = "reconcile",
    confirm = defaultConfirm,
    isTTY = () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
    out = console.log,
    err = console.error,
    ...fixOptions
  }: ReconcileOptions = {}
) => {
  const cwd = resolve(path ?? process.cwd());

  // One agent's engine with the given output; share/unshare by kind and name for this cwd.
  const engine = (
    agent: ReconcileAgent,
    io: { err: (text: string) => void; out: (text: string) => void },
    forKind: ReconcileKind
  ) => {
    const options: FixOptions = {
      ...fixOptions,
      origin,
      isTTY,
      confirm,
      ...io,
    };
    const instructions =
      forKind === "instructions" &&
      instructionsTargets(paths).find(({ id }) => id === agent);
    if (instructions) {
      const section = createInstructions(paths, instructions, options);
      return {
        share: (_kind: ReconcileKind, _name: string, args: object) =>
          section.share({ path: cwd, ...args }),
        unshare: (_kind: ReconcileKind, _name: string, args: object) =>
          section.unshare({ path: cwd, ...args }),
      };
    }
    const servers =
      forKind === "mcp" && mcpTargets(paths).find(({ id }) => id === agent);
    if (servers) {
      const entries = createHarnessMcp(paths, servers, options);
      return {
        share: (_kind: ReconcileKind, name: string, args: object) =>
          entries.share({ name, path: cwd, ...args }),
        unshare: (_kind: ReconcileKind, name: string, args: object) =>
          entries.unshare({ name, path: cwd, ...args }),
      };
    }
    const folder = skillTargets(paths).find(({ id }) => id === agent);
    if (folder) {
      const links = createSkillLinks(paths, folder, options);
      return {
        share: (_kind: ReconcileKind, name: string, args: object) =>
          links.share({ name, path: cwd, ...args }),
        unshare: (_kind: ReconcileKind, name: string, args: object) =>
          links.unshare({ name, path: cwd, ...args }),
      };
    }
    if (agent === "copilot") {
      const shares = createCopilotShare(paths, options);
      return {
        share: (kind: ReconcileKind, name: string, args: object) =>
          shares.share({ kind: kind as ShareKind, name, path: cwd, ...args }),
        unshare: (kind: ReconcileKind, name: string, args: object) =>
          shares.unshare({ kind: kind as ShareKind, name, path: cwd, ...args }),
      };
    }
    const shares = createOpenCodeShare(paths, options);
    // OpenCode never gets a skill step (see the top of this file).
    const kindOf = (kind: ReconcileKind) => kind as Exclude<ShareKind, "skill">;
    return {
      share: (kind: ReconcileKind, name: string, args: object) =>
        shares.share({ kind: kindOf(kind), name, path: cwd, ...args }),
      unshare: (kind: ReconcileKind, name: string, args: object) =>
        shares.unshare({ kind: kindOf(kind), name, path: cwd, ...args }),
    };
  };

  // A dry run of one engine action with its output captured: "go", "already" (already so: nothing to do) or the why.
  const trial = async (
    agent: ReconcileAgent,
    action: "share" | "unshare",
    kind: ReconcileKind,
    name: string
  ): Promise<{ result: "go" | "already" } | { why: string }> => {
    const lines: string[] = [];
    const errors: string[] = [];
    const code = await engine(
      agent,
      {
        out: (text) => lines.push(String(text)),
        err: (text) => errors.push(String(text)),
      },
      kind
    )[action](kind, name, { dryRun: true });
    if (code !== 0) {
      const prefix = core.refused("");
      const why = errors
        .map((line) =>
          line.startsWith(prefix) ? line.slice(prefix.length) : line
        )
        .join(" ");
      return { why: why || words.refusedUnknown };
    }
    if (
      kind === "instructions" ||
      (kind === "mcp" && !OWN.includes(agent as string))
    ) {
      return { result: "go" }; // planned only when it needs a change
    }
    const kindWord = copilot.kinds[kind];
    const folder = skillTargets(paths).find(({ id }) => id === agent);
    const agentWords = agent === "copilot" ? copilot : opencode;
    const already =
      action === "share"
        ? folder
          ? messages().skillLinks.already(name, folder.label)
          : agentWords.alreadyShared(kindWord, name)
        : folder
          ? messages().skillLinks.alreadyNot(name, folder.label)
          : agentWords.alreadyNotShared(kindWord, name);
    return { result: lines.includes(already) ? "already" : "go" };
  };

  // The Claude user item's own path, for the link override (skills and agents only).
  const claudeSource = (kind: "skill" | "agent", name: string): string =>
    kind === "skill"
      ? join(paths.configDir, "skills", name)
      : join(paths.configDir, "agents", `${name}.md`);

  // useHints: trust each scope item's `after` (plan); false reads disk only (apply, after the Claude change).
  const planAgent = async (
    target: Target,
    scope: ReconcileScope,
    useHints: boolean,
    withKept: boolean
  ): Promise<ReconcilePlan["agents"][number]> => {
    const { id: agent, title } = target;
    const { keep } = readChoices(paths);
    const steps: ReconcileStep[] = [];
    const notes: ReconcileNote[] = [];
    const add = (step: Omit<ReconcileStep, "agent" | "title" | "verb">) =>
      steps.push({
        ...step,
        agent,
        title,
        verb: verbOf(target, step.action, step.kind),
      });
    const keys = new Set(
      scope === "all" ? [] : scope.map((item) => keyOf(item.kind, item.name))
    );
    const wild = new Set(
      scope === "all"
        ? []
        : scope
            .filter((item) => item.name === ANY_NAME)
            .map((item) => item.kind)
    );
    const hints = new Map<string, ReconcileScopeItem["after"]>(
      scope === "all" || !useHints
        ? []
        : scope.map((item) => [keyOf(item.kind, item.name), item.after])
    );
    const inScope = (kind: ReconcileKind, name: string): boolean =>
      (scope === "all" ||
        keys.has(keyOf(kind, name)) ||
        wild.has(kind) ||
        // Any rule is part of the one section.
        (kind === "instructions" &&
          scope.some((item) => item.kind === "rule"))) &&
      target.kinds.includes(kind);
    const note = (
      item: { kind: ReconcileKind; name: string; drift?: DriftState },
      reason: ReconcileNote["reason"],
      why: string
    ) => {
      if (!withKept && keep.includes(keepKey(agent, item.kind, item.name))) {
        return; // the user said this difference is on purpose
      }
      notes.push({
        agent,
        title,
        kind: item.kind,
        name: item.name,
        reason,
        why,
        ...(item.drift !== undefined && { drift: item.drift }),
        ...(isSetups(why) && { setup: true }),
      });
    };

    // MCP servers that are off in Claude (or will be, with hints): an entry agentry may not remove still loads there.
    const claude = claudeUserServers(paths);
    const off = new Set(
      scope === "all"
        ? parkedServers(paths)
        : scope
            .filter(
              ({ kind, name, after }) =>
                kind === "mcp" &&
                after === "absent" &&
                (useHints || !Object.hasOwn(claude, name))
            )
            .map(({ name }) => name)
    );
    const noteStillOn = (name: string, state?: DriftState): boolean => {
      const there = off.has(name) && target.hasMcp(name);
      if (there) {
        note(
          { kind: "mcp", name, ...(state !== undefined && { drift: state }) },
          "left",
          there === "setup"
            ? copilot.whyNot.setup
            : words.stillOn(keepKey(agent, "mcp", name))
        );
      }
      return Boolean(there);
    };

    // ---- recorded shares ----
    const drift = target.drift();
    const recorded = new Set(drift.map((item) => keyOf(item.kind, item.name)));
    for (const item of drift) {
      if (!inScope(item.kind, item.name)) {
        continue;
      }
      if (
        item.kind === "mcp" &&
        (item.drift === "changed" ||
          (item.drift === "gone" && item.why !== undefined)) &&
        noteStillOn(item.name, item.drift)
      ) {
        continue;
      }
      if (item.drift === "changed") {
        if (target.same(item.kind, item.name)) {
          continue;
        }
        note(item, "left", item.why ?? messages().sync.drift.changed);
        continue;
      }
      const after = hints.get(keyOf(item.kind, item.name));
      let { drift: state, why } = item;
      let checked = true;
      const linkGone =
        target.linksSkills &&
        item.kind === "skill" &&
        !lexists(claudeSource(item.kind, item.name));
      if (after === "absent" || (after === undefined && linkGone)) {
        if (state !== "gone") {
          state = "gone";
          why = undefined;
        }
      } else if (after === "present" && state === "gone") {
        // The Claude item comes back with the mutation: share it again once it is there.
        state = "outdated";
        why = undefined;
        checked = false;
      }
      if (
        state === "ok" &&
        item.kind === "instructions" &&
        useHints &&
        scope !== "all"
      ) {
        // A preview before the Claude change: the section will be out of date once the rule has changed.
        state = "outdated";
        checked = false;
      }
      if (state === "ok") {
        continue;
      }
      if (why !== undefined) {
        note({ ...item, drift: state }, "skipped", why);
        continue;
      }
      if (state === "gone" && item.idle) {
        continue; // the copy is already gone; the stale record harms nothing
      }
      // Both actions start with the engine's unshare, which acts only on what the store records and still matches.
      const tried = await trial(agent, "unshare", item.kind, item.name);
      if ("why" in tried) {
        note({ ...item, drift: state }, "skipped", tried.why);
        continue;
      }
      if (state === "gone" && tried.result === "already") {
        continue; // the copy is already gone; the stale record harms nothing
      }
      add({
        kind: item.kind,
        name: item.name,
        action: state === "gone" ? "unshare" : "refresh",
        drift: state,
        checked,
      });
    }

    // ---- Claude user items with no record ----
    const seen = new Set<string>(recorded);
    for (const item of target.states()) {
      const key = keyOf(item.kind, item.name);
      if (seen.has(key) || !inScope(item.kind, item.name)) {
        continue;
      }
      seen.add(key);
      if (hints.get(key) === "absent" || item.state === "shared") {
        continue;
      }
      if (item.state !== "notShared") {
        if (item.state === "other" && target.same(item.kind, item.name)) {
          continue;
        }
        note(item, "left", item.why ?? copilot.whyNot.other);
        continue;
      }
      const tried = await trial(agent, "share", item.kind, item.name);
      if ("why" in tried) {
        note(item, "skipped", tried.why);
      } else if (tried.result === "go") {
        add({
          kind: item.kind,
          name: item.name,
          action: "share",
          checked: true,
        });
      }
    }

    // ---- servers that are off in Claude, with no record ----
    for (const name of off) {
      if (!recorded.has(keyOf("mcp", name))) {
        noteStillOn(name);
      }
    }

    // ---- hinted items that are not on disk yet (a dry run before the Claude change) ----
    if (scope !== "all" && useHints) {
      for (const item of scope) {
        const key = keyOf(item.kind, item.name);
        if (
          item.after !== "present" ||
          item.name === ANY_NAME ||
          seen.has(key) ||
          !inScope(item.kind, item.name)
        ) {
          continue;
        }
        seen.add(key);
        const taken = target.taken(item.kind, item.name);
        if (taken !== undefined) {
          note(item, "left", taken);
          continue;
        }
        add({
          kind: item.kind,
          name: item.name,
          action: "share",
          checked: false,
        });
      }
    }

    const order = (
      a: { kind: ReconcileKind; name: string },
      b: { kind: ReconcileKind; name: string }
    ) =>
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      a.name.localeCompare(b.name);
    return { agent, steps: steps.sort(order), notes: notes.sort(order) };
  };

  /** What each present agent needs to match Claude for the scope. Reads only (engine dry runs, output captured). */
  const planWith = async (
    scope: ReconcileScope,
    useHints: boolean,
    withKept = false
  ): Promise<ReconcilePlan> => {
    const agents: ReconcilePlan["agents"] = [];
    for (const target of targetsOf(paths, cwd)) {
      agents.push(await planAgent(target, scope, useHints, withKept));
    }
    return { scope, agents };
  };
  const plan = ({ scope }: { scope: ReconcileScope }): Promise<ReconcilePlan> =>
    planWith(scope, true);
  /** The same plan read from disk only (the Claude change has happened), ignoring every `after` hint. */
  const current = ({
    scope,
  }: {
    scope: ReconcileScope;
  }): Promise<ReconcilePlan> => planWith(scope, false);

  /**
   * Apply a plan: plan its scope again from disk (the Claude change has happened by now), print any note the first plan
   * did not have, confirm unless `yes`, then run the steps through the engines. A dry run writes nothing (print
   * previewLines first). Exit 0 done, declined or nothing to do (refusals are notes); 1 when a write failed.
   */
  const apply = async (
    first: ReconcilePlan,
    { yes = false, dryRun = false, onStep, sink }: ReconcileApplyArgs = {}
  ): Promise<number> => {
    if (dryRun) {
      return 0;
    }
    const now = await planWith(first.scope, false);
    const shown = new Set(
      first.agents.flatMap(({ notes }) => notes.map(noteLine))
    );
    for (const { notes } of now.agents) {
      for (const line of notes.map(noteLine)) {
        if (!shown.has(line)) {
          out(line);
        }
      }
    }
    const steps = now.agents.flatMap((entry) => entry.steps);
    if (steps.length === 0) {
      return 0;
    }
    if (!yes) {
      if (!isTTY()) {
        out(words.rerun);
        return 0;
      }
      if (!(await confirm(words.confirm(steps.length)))) {
        out(words.declined);
        return 0;
      }
    }
    let failed = false;
    for (const step of steps) {
      const io = sink?.(step.agent) ?? { out, err };
      const run = engine(step.agent, io, step.kind);
      let code =
        // The section is updated where it stands.
        step.action === "share" ||
        (step.action === "refresh" && step.kind === "instructions")
          ? 0
          : await run.unshare(step.kind, step.name, { yes: true });
      if (code === 0 && step.action !== "unshare") {
        code = await run.share(step.kind, step.name, { yes: true });
      }
      if (code !== 0) {
        failed = true;
        io.err(words.failed(step.title, itemId(step.kind, step.name)));
      }
      onStep?.(step, code);
    }
    return failed ? 1 : 0;
  };

  // The items sync leaves alone that `item` names: "mcp/browse" for every agent, "copilot:mcp/browse" for one.
  // A server Claude does not have is asked for by name: one that was removed, not parked, is in no list.
  const leftAlone = async (item: string): Promise<ReconcileNote[]> => {
    const server = MCP_ITEM.exec(item)?.[1];
    const scope: ReconcileScope =
      server !== undefined && !claudeHas("mcp", server)
        ? [{ kind: "mcp", name: server, after: "absent" }]
        : "all";
    return (await planWith(scope, false, true)).agents
      .flatMap(({ notes }) => notes)
      .filter(({ agent, kind, name }) =>
        [itemId(kind, name), keepKey(agent, kind, name)].includes(item)
      );
  };
  const find = async (
    items: string[]
  ): Promise<ReconcileNote[] | undefined> => {
    const all: ReconcileNote[] = [];
    for (const item of items) {
      const notes = await leftAlone(item);
      const blocked = notes.find(({ setup }) => setup);
      if (notes.length === 0 || blocked) {
        err(core.refused(blocked?.why ?? words.noSuchLeft(item)));
        return undefined;
      }
      all.push(...notes);
    }
    return all;
  };

  /** Stop mentioning these differences. Nothing else changes. Exit 1 when one is not left alone. */
  const keep = async (items: string[]): Promise<number> => {
    const notes = await find(items);
    if (!notes) {
      return 1;
    }
    const choices = readChoices(paths);
    writeChoices(paths, {
      ...choices,
      keep: [
        ...choices.keep,
        ...notes.map((note) => keepKey(note.agent, note.kind, note.name)),
      ],
    });
    for (const note of notes) {
      out(words.kept(note.title, itemId(note.kind, note.name)));
    }
    return 0;
  };

  const claudeHas = (kind: ReconcileKind, name: string): boolean =>
    kind === "instructions"
      ? claudeInstructions(paths).length > 0
      : kind === "mcp"
        ? Object.hasOwn(claudeUserServers(paths), name)
        : kind === "rule"
          ? lexists(join(paths.configDir, "rules", `${name}.md`))
          : lexists(claudeSource(kind, name));

  /** Put Claude's version in place of what is there (backed up); an item Claude no longer has is removed. */
  const replace = async (
    items: string[],
    { yes = false, dryRun = false }: { dryRun?: boolean; yes?: boolean } = {}
  ): Promise<number> => {
    const notes = await find(items);
    if (!notes) {
      return 1;
    }
    const targets = targetsOf(paths, cwd);
    for (const { agent, kind, name } of notes) {
      // Asked before anything is taken away: a server or agent that cannot be shared must not leave a hole.
      const why = claudeHas(kind, name)
        ? targets
            .find(({ id, kinds }) => id === agent && kinds.includes(kind))
            ?.refusal(kind, name)
        : undefined;
      if (why !== undefined) {
        err(core.refused(why));
        return 1;
      }
    }
    for (const { title, kind, name } of notes) {
      out(words.replacing(title, itemId(kind, name), claudeHas(kind, name)));
    }
    if (dryRun) {
      return 0;
    }
    if (!yes) {
      if (!isTTY()) {
        out(words.rerun);
        return 0;
      }
      if (!(await confirm(words.confirm(notes.length)))) {
        out(words.declined);
        return 0;
      }
    }
    let failed = false;
    for (const { agent, title, kind, name } of notes) {
      const run = engine(agent, { out: () => undefined, err }, kind);
      let code = await run.unshare(kind, name, { yes: true, replace: true });
      if (code === 0 && claudeHas(kind, name)) {
        code = await run.share(kind, name, { yes: true });
      }
      if (code === 0) {
        out(words.replaced(title, itemId(kind, name)));
      } else {
        failed = true;
        err(words.failed(title, itemId(kind, name)));
      }
    }
    const choices = readChoices(paths);
    const done = notes.map((note) => keepKey(note.agent, note.kind, note.name));
    if (!failed && choices.keep.some((item) => done.includes(item))) {
      writeChoices(paths, {
        ...choices,
        keep: choices.keep.filter((item) => !done.includes(item)),
      });
    }
    return failed ? 1 : 0;
  };

  return { plan, current, previewLines, apply, keep, replace };
};

// ---- a mutation plus the agents ----

export interface WithAgentsOptions extends ReconcileOptions {
  /** The mutation asks (or only previews without a terminal) unless `yes`: a preview-only run then prints the agent lines. */
  confirms?: boolean;
  dryRun?: boolean;
  yes?: boolean;
}

/** A scope known before the mutation, or one read from disk after it (fix and undo: the files the set wrote). */
export type ScopeSource = ReconcileScope | (() => ReconcileScope);

/** Whether there is any agent to keep in step: Copilot, OpenCode or one that was turned on. */
export const agentsPresent = (paths: Paths): boolean =>
  existsSync(paths.copilotDir) ||
  existsSync(paths.opencodeDir) ||
  skillTargets(paths).length > 0 ||
  instructionsTargets(paths).length > 0 ||
  mcpTargets(paths).length > 0;

/**
 * Run a Claude mutation, then make every present agent match for `scope`. With no agent folder it is exactly `run()`.
 * A dry run (or a preview-only run of a mutation that confirms) prints the agent lines after the mutation's own
 * preview and writes nothing. A real run applies reconcile only when the mutation returned 0 (its confirm already
 * covered the agents), printing the lines first. Exit code: the mutation's when it failed, else 1 only for a failed
 * agent write; refusals are notes.
 */
export const withAgents = async (
  paths: Paths,
  scope: ScopeSource,
  run: () => number | Promise<number>,
  {
    dryRun = false,
    yes = false,
    confirms = false,
    ...options
  }: WithAgentsOptions = {}
): Promise<number> => {
  if (!agentsPresent(paths)) {
    return run();
  }
  const code = await run();
  if (code !== 0) {
    return code;
  }
  const {
    out = console.log,
    isTTY = () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
  } = options;
  const reconcile = createReconcile(paths, options);
  const print = (plan: ReconcilePlan): void => {
    for (const line of previewLines(plan)) {
      out(line);
    }
  };
  if (dryRun || (confirms && !yes && !isTTY())) {
    if (typeof scope !== "function") {
      print(await reconcile.plan({ scope }));
    }
    return 0;
  }
  const resolved = typeof scope === "function" ? scope() : scope;
  if (Array.isArray(resolved) && resolved.length === 0) {
    return 0;
  }
  const now = await reconcile.current({ scope: resolved });
  print(now);
  return reconcile.apply(now, { yes: true });
};

// ---- scope from files ----

const lexistsItem = (file: string): "present" | "absent" =>
  lexists(file) ? "present" : "absent";

/** The Claude user items a list of files belongs to: ~/.claude.json is every MCP server, skills/, agents/ and rules/ one item. */
export const scopeOfFiles = (
  paths: Paths,
  files: string[],
  /** What the files' items look like after the mutation, when disk does not say yet (a restore, before it runs). */
  forceAfter?: ReconcileScopeItem["after"]
): ReconcileScopeItem[] => {
  const found = new Map<string, ReconcileScopeItem>();
  const add = (item: ReconcileScopeItem): void => {
    found.set(keyOf(item.kind, item.name), item);
  };
  for (const file of files) {
    if (file === join(paths.configDir, "CLAUDE.md")) {
      add({ kind: "instructions", name: ANY_NAME, after: "present" });
      continue;
    }
    if (file === paths.claudeJson) {
      add({ kind: "mcp", name: ANY_NAME, after: "present" });
      continue;
    }
    for (const [dir, kind] of [
      ["skills", "skill"],
      ["agents", "agent"],
      ["rules", "rule"],
    ] as const) {
      const root = join(paths.configDir, dir);
      if (!file.startsWith(root + sep)) {
        continue;
      }
      const [first] = relative(root, file).split(sep);
      const name = kind === "skill" ? first : basename(first, ".md");
      if (name && (kind === "skill" || first.endsWith(".md"))) {
        add({
          kind,
          name,
          after: forceAfter ?? lexistsItem(join(root, first)),
        });
      }
    }
  }
  return [...found.values()];
};

/** The backup sets that exist now and which are undone, taken before a fix or an undo. */
export const setsSnapshot = (
  paths: Paths
): { names: Set<string>; undone: Set<string> } => {
  const sets = loadSets(paths);
  return {
    names: new Set(sets.map((set) => set.name)),
    undone: new Set(
      sets.filter((set) => set.manifest?.undoneAt).map((set) => set.name)
    ),
  };
};

/** The scope of the files in every non-reconcile set made, or undone, since `before`. */
export const scopeSince = (
  paths: Paths,
  before: ReturnType<typeof setsSnapshot>
): ReconcileScopeItem[] =>
  scopeOfFiles(
    paths,
    loadSets(paths)
      .filter(
        (set) =>
          set.manifest !== null &&
          set.manifest.origin !== "reconcile" &&
          (!before.names.has(set.name) ||
            (set.manifest.undoneAt && !before.undone.has(set.name)))
      )
      .flatMap((set) =>
        (set.manifest?.files ?? []).flatMap((file) => [
          file.path,
          file.realPath,
        ])
      )
  );

const OWN = ["copilot", "opencode"];

/** An agent and how it compares with Claude; the ones turned on with `agentry harness on` are one entry together. */
export interface AgentStatus {
  /** What `agentry sync` would change. */
  differ: number;
  label: string;
  /** What differs and sync does not touch, without what setup added and what the user chose to keep. */
  left: number;
  name: ReconcileAgent;
}

/**
 * The agents present on this machine, Copilot first. Read from disk without running the engines, but counted the way sync
 * acts: `differ` is what it would change, `left` is what it would only mention.
 */
export const agentsStatus = (
  paths: Paths,
  cwd: string = process.cwd()
): AgentStatus[] => {
  const { keep } = readChoices(paths);
  const parked = parkedServers(paths);
  const all = targetsOf(paths, cwd).map((target) => {
    const drift = target.drift();
    const recorded = new Set(drift.map((item) => keyOf(item.kind, item.name)));
    let differ = 0;
    let left = 0;
    const count = (
      { kind, name }: { kind: ReconcileKind; name: string },
      leave: boolean
    ) => {
      if (!leave) {
        differ += 1;
      } else if (!keep.includes(keepKey(target.id, kind, name))) {
        left += 1;
      }
    };
    for (const item of drift) {
      const linkGone =
        target.linksSkills &&
        item.kind === "skill" &&
        !lexists(join(paths.configDir, "skills", item.name));
      if (item.drift === "changed" || item.why !== undefined) {
        if (!(item.drift === "changed" && target.same(item.kind, item.name))) {
          count(item, true);
        }
      } else if (!item.idle && (item.drift !== "ok" || linkGone)) {
        count(item, false);
      }
    }
    for (const item of target.states()) {
      if (recorded.has(keyOf(item.kind, item.name))) {
        continue;
      }
      if (item.state === "notShared") {
        count(item, target.refusal(item.kind, item.name) !== undefined);
      } else if (
        item.state === "other" &&
        !isSetups(item.why) &&
        !target.same(item.kind, item.name)
      ) {
        count(item, true);
      }
    }
    for (const name of parked) {
      if (!recorded.has(keyOf("mcp", name)) && target.hasMcp(name) === true) {
        count({ kind: "mcp", name }, true);
      }
    }
    return { target, differ, left };
  });
  const own = all.filter(({ target }) => OWN.includes(target.id));
  const turnedOn = all.filter(({ target }) => !OWN.includes(target.id));
  const names = [
    ...new Set(turnedOn.flatMap(({ target }) => target.title.split(", "))),
  ];
  const sum = (key: "differ" | "left") =>
    turnedOn.reduce((total, item) => total + item[key], 0);
  return [
    ...own.map(({ target, differ, left }) => ({
      name: target.id,
      label: target.label,
      differ,
      left,
    })),
    ...(turnedOn.length > 0
      ? [
          {
            name: "turned-on",
            label: shortLabel(names),
            differ: sum("differ"),
            left: sum("left"),
          },
        ]
      : []),
  ];
};
