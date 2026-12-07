// Make every present agent (GitHub Copilot, OpenCode) match Claude's user items for a scope. Claude stays the source of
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
// OpenCode gets nothing for skills: it reads ~/.claude/skills itself.
//
// Every step is tried first as an engine dry run with its output captured; a refusal (a secret in command/url, a model
// alias, a repo agent of the same name, a copy agentry did not write) becomes a "skipped" note, never an exit 1. Only a
// write that fails in apply() exits 1.
//
// `after` in a scope item: what the mutation leaves behind. plan() trusts it where disk disagrees on whether the Claude
// item exists (a dry run, before the Claude change); such a share cannot be tried yet, so it is planned unchecked.
// apply() always plans again from disk, because by then the Claude change has happened.

import { existsSync, lstatSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";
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
import { messages } from "./messages.js";
import {
  createOpenCodeShare,
  opencodeAgentStates,
  opencodeMcpStates,
  opencodeRuleStates,
} from "./opencode-share.js";
import type { Paths } from "./paths.js";
import {
  copilotDrift,
  type DriftItem,
  type DriftState,
  opencodeDrift,
} from "./share-drift.js";
import type { FixOptions } from "./types.js";

const { reconcile: words, copilot, opencode, core } = messages();

export type ReconcileAgent = "copilot" | "opencode";
export type ReconcileKind = ShareKind;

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
}

export interface ReconcileNote {
  agent: ReconcileAgent;
  drift?: DriftState;
  kind: ReconcileKind;
  name: string;
  /** left: not agentry's to change (changed, other, setup). skipped: the engine refuses the step. */
  reason: "left" | "skipped";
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

const AGENTS: ReconcileAgent[] = ["copilot", "opencode"];
/** A scope item with this name stands for every Claude user item of its kind (used for ~/.claude.json: every MCP server). */
export const ANY_NAME = "*";
const KIND_ORDER: ReconcileKind[] = ["skill", "agent", "rule", "mcp"];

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
const itemId = (kind: ReconcileKind, name: string): string => `${kind}/${name}`;

/** The words for a step: "Copilot: link skill x", "OpenCode: add MCP server y". */
const stepLine = (step: ReconcileStep): string => {
  const link = step.agent === "copilot" && step.kind === "skill";
  const verb =
    step.action === "refresh"
      ? words.verbs.refresh
      : step.action === "unshare"
        ? link
          ? words.verbs.unlink
          : words.verbs.remove
        : link
          ? words.verbs.link
          : (step.agent === "copilot" && step.kind === "rule") ||
              (step.agent === "opencode" && step.kind === "agent") ||
              (step.agent === "copilot" && step.kind === "agent")
            ? words.verbs.write
            : words.verbs.add;
  return words.step(
    words.agents[step.agent],
    verb,
    copilot.kinds[step.kind],
    step.name
  );
};

const noteLine = (note: ReconcileNote): string =>
  (note.reason === "left" ? words.left : words.skipped)(
    words.agents[note.agent],
    itemId(note.kind, note.name),
    note.why
  );

/** The agent lines of a plan, steps then notes, per agent. Empty when nothing would change or be reported. */
export const previewLines = (plan: ReconcilePlan): string[] =>
  plan.agents.flatMap(({ steps, notes }) => [
    ...steps.map(stepLine),
    ...notes.map(noteLine),
  ]);

// The Claude user items not recorded in this agent's store, with their state (other/setup carry a why).
const unrecordedStates = (
  paths: Paths,
  cwd: string,
  agent: ReconcileAgent
): {
  kind: ReconcileKind;
  name: string;
  state: "shared" | "notShared" | "other" | "setup";
  why?: string;
}[] => {
  if (agent === "copilot") {
    return shareState(paths, cwd).map((item) => ({
      kind: item.kind,
      name: item.name,
      state: item.state === "repoWins" ? "notShared" : item.state,
      ...(item.state === "other" && { why: copilot.whyNot.other }),
      ...(item.state === "setup" && { why: copilot.whyNot.setup }),
    }));
  }
  return [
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
};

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
  const present = (agent: ReconcileAgent): boolean =>
    existsSync(agent === "copilot" ? paths.copilotDir : paths.opencodeDir);

  // One agent's engine with the given output; share/unshare by kind and name for this cwd.
  const engine = (
    agent: ReconcileAgent,
    io: { err: (text: string) => void; out: (text: string) => void }
  ) => {
    const options: FixOptions = {
      ...fixOptions,
      origin,
      isTTY,
      confirm,
      ...io,
    };
    if (agent === "copilot") {
      const shares = createCopilotShare(paths, options);
      return {
        share: (kind: ReconcileKind, name: string, args: object) =>
          shares.share({ kind, name, path: cwd, ...args }),
        unshare: (kind: ReconcileKind, name: string, args: object) =>
          shares.unshare({ kind, name, path: cwd, ...args }),
      };
    }
    const shares = createOpenCodeShare(paths, options);
    // OpenCode never gets a skill step (see the top of this file).
    const kindOf = (kind: ReconcileKind) =>
      kind as Exclude<ReconcileKind, "skill">;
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
    const code = await engine(agent, {
      out: (text) => lines.push(String(text)),
      err: (text) => errors.push(String(text)),
    })[action](kind, name, { dryRun: true });
    if (code !== 0) {
      const prefix = core.refused("");
      const why = errors
        .map((line) =>
          line.startsWith(prefix) ? line.slice(prefix.length) : line
        )
        .join(" ");
      return { why: why || words.refusedUnknown };
    }
    const agentWords = agent === "copilot" ? copilot : opencode;
    const kindWord = agentWords.kinds[kind];
    const already =
      action === "share"
        ? agentWords.alreadyShared(kindWord, name)
        : agentWords.alreadyNotShared(kindWord, name);
    return { result: lines.includes(already) ? "already" : "go" };
  };

  // The Claude user item's own path, for the link override (skills and agents only).
  const claudeSource = (kind: "skill" | "agent", name: string): string =>
    kind === "skill"
      ? join(paths.configDir, "skills", name)
      : join(paths.configDir, "agents", `${name}.md`);

  // Whether the place a new Copilot share would go is free, for an item that is not on disk yet (a hinted share).
  const copilotFree = (kind: ReconcileKind, name: string): { why?: string } => {
    if (kind === "mcp") {
      return {}; // the engine checks the MCP entry at apply
    }
    const state = diskState(
      { kind, name, path: sharePath(paths, kind, name) },
      readShareStore(paths),
      readSetupOwned(paths).files
    );
    return state === "setup"
      ? { why: copilot.whyNot.setup }
      : state === "notShared"
        ? {}
        : { why: copilot.whyNot.other };
  };

  // useHints: trust each scope item's `after` (plan); false reads disk only (apply, after the Claude change).
  const planAgent = async (
    agent: ReconcileAgent,
    scope: ReconcileScope,
    useHints: boolean
  ): Promise<ReconcilePlan["agents"][number]> => {
    const steps: ReconcileStep[] = [];
    const notes: ReconcileNote[] = [];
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
      (scope === "all" || keys.has(keyOf(kind, name)) || wild.has(kind)) &&
      (agent === "copilot" || kind !== "skill");
    const note = (
      item: { kind: ReconcileKind; name: string; drift?: DriftState },
      reason: ReconcileNote["reason"],
      why: string
    ) =>
      notes.push({
        agent,
        kind: item.kind,
        name: item.name,
        reason,
        why,
        ...(item.drift !== undefined && { drift: item.drift }),
      });

    // ---- recorded shares ----
    const drift: DriftItem[] =
      agent === "copilot" ? copilotDrift(paths) : opencodeDrift(paths);
    const recorded = new Set(drift.map((item) => keyOf(item.kind, item.name)));
    for (const item of drift) {
      if (!inScope(item.kind, item.name)) {
        continue;
      }
      if (item.drift === "changed") {
        note(item, "left", item.why ?? messages().sync.drift.changed);
        continue;
      }
      const after = hints.get(keyOf(item.kind, item.name));
      let { drift: state, why } = item;
      let checked = true;
      const linkGone =
        agent === "copilot" &&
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
      if (state === "ok") {
        continue;
      }
      if (why !== undefined) {
        note({ ...item, drift: state }, "skipped", why);
        continue;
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
      steps.push({
        agent,
        kind: item.kind,
        name: item.name,
        action: state === "gone" ? "unshare" : "refresh",
        drift: state,
        checked,
      });
    }

    // ---- Claude user items with no record ----
    const seen = new Set<string>(recorded);
    for (const item of unrecordedStates(paths, cwd, agent)) {
      const key = keyOf(item.kind, item.name);
      if (seen.has(key) || !inScope(item.kind, item.name)) {
        continue;
      }
      seen.add(key);
      if (hints.get(key) === "absent" || item.state === "shared") {
        continue;
      }
      if (item.state !== "notShared") {
        note(item, "left", item.why ?? copilot.whyNot.other);
        continue;
      }
      const tried = await trial(agent, "share", item.kind, item.name);
      if ("why" in tried) {
        note(item, "skipped", tried.why);
      } else if (tried.result === "go") {
        steps.push({
          agent,
          kind: item.kind,
          name: item.name,
          action: "share",
          checked: true,
        });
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
        const free =
          agent === "copilot" ? copilotFree(item.kind, item.name) : {};
        if (free.why !== undefined) {
          note(item, "left", free.why);
          continue;
        }
        steps.push({
          agent,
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
    useHints: boolean
  ): Promise<ReconcilePlan> => {
    const agents: ReconcilePlan["agents"] = [];
    for (const agent of AGENTS) {
      if (present(agent)) {
        agents.push(await planAgent(agent, scope, useHints));
      }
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
      const run = engine(step.agent, io);
      let code =
        step.action === "share"
          ? 0
          : await run.unshare(step.kind, step.name, { yes: true });
      if (code === 0 && step.action !== "unshare") {
        code = await run.share(step.kind, step.name, { yes: true });
      }
      if (code !== 0) {
        failed = true;
        io.err(
          words.failed(words.agents[step.agent], itemId(step.kind, step.name))
        );
      }
      onStep?.(step, code);
    }
    return failed ? 1 : 0;
  };

  return { plan, current, previewLines, apply };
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

/** Whether Copilot or OpenCode is installed (its folder exists), the same test plan() uses. */
export const agentsPresent = (paths: Paths): boolean =>
  existsSync(paths.copilotDir) || existsSync(paths.opencodeDir);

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

/**
 * How many Claude user items a present agent differs on, read from disk without running the engines (so a step the
 * engine would refuse still counts; `agentry sync` lists those as notes). Recorded shares that are not ok, Copilot
 * links whose Claude source is gone, and items never shared.
 */
export const agentDiffer = (
  paths: Paths,
  agent: ReconcileAgent,
  cwd: string = process.cwd()
): number => {
  const drift =
    agent === "copilot" ? copilotDrift(paths) : opencodeDrift(paths);
  const recorded = new Set(drift.map((item) => keyOf(item.kind, item.name)));
  const differing = drift.filter(
    (item) =>
      item.drift !== "ok" ||
      (agent === "copilot" &&
        (item.kind === "skill" || item.kind === "agent") &&
        !lexists(
          item.kind === "skill"
            ? join(paths.configDir, "skills", item.name)
            : join(paths.configDir, "agents", `${item.name}.md`)
        ))
  ).length;
  const unshared = unrecordedStates(paths, cwd, agent).filter(
    (item) =>
      item.state === "notShared" && !recorded.has(keyOf(item.kind, item.name))
  ).length;
  return differing + unshared;
};

/** The agents present on this machine, Copilot first, with the number of items each differs on. */
export const agentsStatus = (
  paths: Paths,
  cwd?: string
): { differ: number; name: ReconcileAgent }[] =>
  AGENTS.filter((agent) =>
    existsSync(agent === "copilot" ? paths.copilotDir : paths.opencodeDir)
  ).map((name) => ({ name, differ: agentDiffer(paths, name, cwd) }));
