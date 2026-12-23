// The UI's only door to lib/: every read and every action goes through the same functions the CLI uses.
// `makePaths(dir)` builds the paths for one project folder; options reach the lib factories so tests can inject fixtures.

import { join } from "node:path";
import { createAgents } from "./agents.js";
import {
  agentsStatus,
  type ReconcileScope,
  type ScopeSource,
  scopeOfFiles,
  scopeSince,
  setsSnapshot,
  type WithAgentsOptions,
  withAgents,
} from "./agents-reconcile.js";
import { createBackups } from "./backups.js";
import { type CatalogOptions, createCatalog } from "./catalog.js";
import { createDoctor, type DoctorOptions } from "./doctor.js";
import { createFix, findingKey } from "./fix.js";
import { createFixUndo } from "./fix-undo.js";
import { createHarnesses } from "./harness-detect.js";
import { createHarnessToggle } from "./harness-toggle.js";
import { createHookToggle, type HookAction } from "./hook-toggle.js";
import type { AddArgs, SetArgs } from "./mcp-edit.js";
import { createMcpEdit } from "./mcp-edit.js";
import { createMcpToggle } from "./mcp-toggle.js";
import { type OpenFileOptions, openFile as open } from "./open-file.js";
import type { Paths } from "./paths.js";
import type { PluginInstallArgs } from "./plugin-install.js";
import { createPluginInstall } from "./plugin-install.js";
import { createPluginToggle } from "./plugin-toggle.js";
import { createRules } from "./rules.js";
import { createShelf } from "./shelf.js";
import { createStatus } from "./status.js";
import type { Finding, FixOptions } from "./types.js";
import { createUsageStore, DAY, DEFAULT_DAYS } from "./usage-store.js";

const failure = (error: unknown) =>
  `failed (${(error as { code?: string; name?: string } | undefined)?.code ?? (error as { name?: string } | undefined)?.name ?? "error"})`;

// Runs fn with out/err/warn collected into lines instead of printed.
interface Io {
  err: (line: unknown) => void;
  out: (line: unknown) => void;
  warn: (line: unknown) => void;
}
type DeepPartial<T> = T extends (infer U)[]
  ? DeepPartial<U>[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;
interface Outcome {
  ok: boolean;
  text: string;
}
interface Preview {
  appliable: boolean;
  text: string;
}
interface HookCall {
  action: HookAction;
  dir: string;
  scope?: string;
  selector: string;
}
type McpAddCall = Omit<AddArgs, "path" | "dryRun" | "yes"> & {
  dir: string;
  dryRun?: boolean;
};
type McpSetCall = Omit<SetArgs, "path" | "dryRun" | "yes"> & {
  dir: string;
  dryRun?: boolean;
};

const capture = async <T>(
  make: (io: Io) => T,
  run: (made: T, io: Io) => number | Promise<number>
) => {
  const lines: string[] = [];
  const push = (line: unknown) => lines.push(String(line));
  const io = { out: push, err: push, warn: push };
  const code = await run(make(io), io);
  return { code, lines };
};

export interface DataOptions {
  catalogOptions?: CatalogOptions;
  doctorOptions?: DoctorOptions;
  fixOptions?: FixOptions;
  makePaths: (dir: string) => Paths;
  now?: () => Date;
  openOptions?: OpenFileOptions;
}

export const createData = ({
  makePaths,
  doctorOptions = {},
  fixOptions = {},
  catalogOptions = {},
  openOptions = {},
  now = () => new Date(),
}: DataOptions) => {
  const doctorFor = (paths: Paths) =>
    createDoctor(paths, {
      out: () => undefined,
      err: () => undefined,
      ...doctorOptions,
    });
  const fixFor = (paths: Paths, io: Partial<Io>) =>
    createFix(paths, {
      ...io,
      doctor: () => doctorFor(paths),
      now,
      ...fixOptions,
    });

  // A Claude mutation plus every present agent (agents-reconcile.ts): a dry run adds the agent lines to the preview, a
  // real run applies them. Agent output joins the mutation's lines.
  const alongside = (
    paths: Paths,
    io: Io,
    dryRun: boolean,
    scope: ScopeSource,
    run: () => number | Promise<number>
  ): Promise<number> => {
    const options: WithAgentsOptions = {
      out: io.out,
      err: io.err,
      now,
      isTTY: fixOptions.isTTY,
      confirm: fixOptions.confirm,
      runCommand: fixOptions.runCommand,
      dryRun,
      yes: !dryRun,
    };
    return withAgents(paths, scope, run, options);
  };

  // Collects everything a tab shows; a failed part is reported, never thrown, so one bad file cannot blank the UI.
  const load = (dir: string) => {
    const paths = makePaths(dir);
    // A failed part falls back to `fallback` plus a loadError note (an array fallback spreads to a plain object, as it always has).
    const attempt = <T extends object>(
      name: string,
      fn: () => T,
      fallback: DeepPartial<T>
    ): T & { loadError?: string } => {
      try {
        return fn();
      } catch (error) {
        return { ...fallback, loadError: `${name} ${failure(error)}` } as T & {
          loadError?: string;
        };
      }
    };
    const noIo = {
      out: () => undefined,
      err: () => undefined,
      warn: () => undefined,
    };
    return {
      dir,
      paths,
      // Present agents (Copilot, OpenCode) and how many Claude user items each differs on (`agentry sync` fixes them).
      otherAgents: attempt(
        "other agents",
        () => ({ list: agentsStatus(paths, dir) }),
        { list: [] }
      ).list,
      harnesses: attempt(
        "coding agents",
        () => createHarnesses(paths, noIo).entries(dir),
        []
      ),
      status: attempt(
        "status",
        () =>
          createStatus(paths, {
            out: () => undefined,
            err: () => undefined,
          }).collect(dir),
        {
          project: { cwd: dir, root: dir },
          skills: { items: [], skipped: [] },
          mcp: { servers: [] },
          hooks: { items: [] },
          plugins: { items: [], marketplaces: [] },
          tokens: { measured: 0 },
          errors: [],
        }
      ),
      doctor: attempt("doctor", () => doctorFor(paths).collect(dir), {
        findings: [],
        summary: { error: 0, warning: 0, info: 0 },
        errors: [],
      }),
      backups: attempt(
        "backups",
        () => createBackups(paths, { ...noIo, now }).entries(),
        []
      ),
      parkedHooks: attempt(
        "parked hooks",
        () => createHookToggle(paths).listParked(),
        []
      ),
      parked: attempt("parked", () => createMcpToggle(paths).listParked(), []),
      rules: attempt("rules", () => createRules(paths, noIo).entries(), []),
      agents: attempt("agents", () => createAgents(paths, noIo).entries(), []),
      groups: attempt("shelf", () => createShelf(paths, noIo).groups(), []),
      catalog: attempt(
        "catalog",
        () => {
          const catalog = createCatalog(paths, { ...noIo, ...catalogOptions });
          return { fetched: catalog.fetched(), entries: catalog.entries() };
        },
        { fetched: false, entries: [] }
      ),
    };
  };

  // Reads what is new in the logs, so that the next `load` shows it. A UI calls this after its first screen: it can take a
  // few seconds the first time, and `load` never waits for it.
  const refreshUsage = async ({
    dir,
    signal,
  }: {
    dir: string;
    /** Stops it, so that leaving a UI does not wait for the logs. */
    signal?: AbortSignal;
  }) => {
    const at = now().getTime();
    await createUsageStore(makePaths(dir)).read(
      at - DEFAULT_DAYS * DAY,
      at,
      signal
    );
    return { ok: true };
  };

  // Opens one of the files the screens show in the user's editor. The list is read again here, never taken from the caller.
  const openFile = ({ dir, file }: { dir: string; file: string }) => {
    const { agents, groups, parkedHooks, rules, status } = load(dir);
    const items = <T>(part: T[]) => (Array.isArray(part) ? part : []);
    const skillFile = (source: string) => join(source, "SKILL.md");
    const listed = new Set([
      ...status.skills.items.map((item) => skillFile(item.source)),
      ...items(groups).flatMap((group) =>
        group.items.map((item) => skillFile(item.source))
      ),
      ...status.mcp.servers.map((server) => server.source),
      ...status.hooks.items.map((hook) => hook.source),
      ...items(parkedHooks).map((hook) => hook.source),
      ...items(rules).map((rule) => rule.path),
      ...items(agents).map((agent) => agent.path),
    ]);
    return open(file, listed, openOptions);
  };

  // target: "group" or "group/skill". Returns { ok, message } with the shelf's own output.
  const toggleShelf = async ({
    dir,
    target,
    on,
    global,
  }: {
    dir: string;
    target: string;
    on: boolean;
    global?: boolean;
  }) => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => createShelf(paths, io),
      (shelf, io) =>
        global
          ? alongside(
              paths,
              io,
              false,
              shelf.scopeFor(on ? "on" : "off", [target], { global }),
              () => (on ? shelf.on : shelf.off)([target], { global })
            )
          : (on ? shelf.on : shelf.off)([target], { global })
    );
    return {
      ok: code === 0,
      message: lines.join("\n") || `${target} ${on ? "on" : "off"}`,
    };
  };

  // Moves a skill between ~/.claude/skills and the shelf with the shelf's own checks (no overwrite, refuses while linked).
  // dryRun previews: nothing moves. Returns { ok, text }.
  const moveSkill = async ({
    dir,
    action,
    args,
    dryRun = false,
    options = {},
  }: {
    dir: string;
    action: "shelve" | "unshelve" | "promote" | "demote" | "remove";
    args: string[];
    dryRun?: boolean;
    options?: { project?: boolean; backup?: boolean };
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => createShelf(paths, io),
      (shelf, io) => {
        const call = () =>
          (shelf[action] as (...call: unknown[]) => number)(...args, {
            dryRun,
            ...options,
          });
        return options.project
          ? call()
          : alongside(paths, io, dryRun, shelf.scopeFor(action, args), call);
      }
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };
  const shelveSkill = ({
    dir,
    skill,
    group,
    dryRun,
    project,
  }: {
    dir: string;
    skill: string;
    group: string;
    dryRun?: boolean;
    project?: boolean;
  }) =>
    moveSkill({
      dir,
      action: "shelve",
      args: [skill, group],
      dryRun,
      options: { project },
    });
  const unshelveSkill = ({
    dir,
    target,
    dryRun,
  }: {
    dir: string;
    target: string;
    dryRun?: boolean;
  }) => moveSkill({ dir, action: "unshelve", args: [target], dryRun });
  // Moves a real skill folder between this project and ~/.claude/skills (src/lib/shelf.ts promote/demote). Preview with dryRun.
  const promoteSkill = ({
    dir,
    skill,
    dryRun,
  }: {
    dir: string;
    skill: string;
    dryRun?: boolean;
  }) => moveSkill({ dir, action: "promote", args: [skill], dryRun });
  const demoteSkill = ({
    dir,
    skill,
    dryRun,
  }: {
    dir: string;
    skill: string;
    dryRun?: boolean;
  }) => moveSkill({ dir, action: "demote", args: [skill], dryRun });
  // Deletes a skill after copying it to the backups (see src/lib/shelf.ts remove). Preview with dryRun.
  const removeSkill = ({
    dir,
    target,
    dryRun,
    project,
    backup = true,
  }: {
    dir: string;
    target: string;
    dryRun?: boolean;
    project?: boolean;
    backup?: boolean;
  }) =>
    moveSkill({
      dir,
      action: "remove",
      args: [target],
      dryRun,
      options: { project, backup },
    });

  // Backups manager (src/lib/backups.ts): restore a removed skill, delete or prune backups. Previews are the lib's own dry run.
  const backupsFor = (dir: string, io: Io) =>
    createBackups(makePaths(dir), { ...io, now });
  const restoreBackup = async ({
    dir,
    id,
    dryRun = false,
  }: {
    dir: string;
    id: string;
    dryRun?: boolean;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => backupsFor(dir, io),
      (backups, io) => {
        const target = backups.restoreTarget(id);
        return alongside(
          paths,
          io,
          dryRun,
          target === undefined ? [] : scopeOfFiles(paths, [target], "present"),
          () => backups.restore(id, { dryRun })
        );
      }
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };
  const pruneBackups = async ({
    dir,
    ids,
    olderThan,
    all,
    dryRun = false,
  }: {
    dir: string;
    ids?: string[];
    olderThan?: number;
    all?: boolean;
    dryRun?: boolean;
  }): Promise<Outcome> => {
    const { code, lines } = await capture(
      (io) => backupsFor(dir, io),
      (backups) => backups.prune({ ids, olderThan, all, dryRun, yes: !dryRun })
    );
    const text = lines
      .join("\n")
      .replace(/\n?Dry run: nothing deleted\./, "")
      .trim();
    return {
      ok:
        code === 0 &&
        (dryRun ? lines.some((line) => line.startsWith("Would delete")) : true),
      text,
    };
  };

  // The agentry-labs catalog: fetch (network, cached), install its skills, agents, rules, CLAUDE.md files and MCP servers, update. Each returns { ok, text }.
  const catalogFor = (dir: string, io: Partial<Io> & { now?: () => Date }) =>
    createCatalog(makePaths(dir), { ...io, ...catalogOptions });
  const refreshCatalog = async ({ dir }: { dir: string }): Promise<Outcome> => {
    // one tick, so "Fetching..." can paint before the blocking git call
    await new Promise((resolve) => setTimeout(resolve, 30));
    const { code, lines } = await capture(
      (io) => catalogFor(dir, io),
      (catalog) => catalog.refresh()
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };
  // project: agents and MCP servers go to this project. A real run answers the engine's question with y (the UI asked already).
  const addFromCatalog = async ({
    dir,
    names,
    group,
    project,
    dryRun = false,
  }: {
    dir: string;
    names: string[];
    group?: string;
    project?: boolean;
    dryRun?: boolean;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => catalogFor(dir, io),
      (catalog, io) =>
        alongside(
          paths,
          io,
          dryRun,
          catalog.scopeFor("add", names, { project }),
          () => catalog.add(names, { group, project, dryRun, yes: !dryRun })
        )
    );
    return {
      ok: code === 0,
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing written\./, "")
        .trim(),
    };
  };
  const updateFromCatalog = async ({
    dir,
    names,
    dryRun = false,
  }: {
    dir: string;
    names: string[];
    dryRun?: boolean;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => catalogFor(dir, io),
      (catalog, io) =>
        alongside(paths, io, dryRun, catalog.scopeFor("update", names), () =>
          catalog.update(names, { dryRun, yes: !dryRun })
        )
    );
    return {
      ok: code === 0,
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing changed\./, "")
        .trim(),
    };
  };
  // An installed catalog agent (target: agent/<name>): delete after a copy to the backups. Preview with dryRun.
  const removeAgent = async ({
    dir,
    target,
    project,
    dryRun = false,
    backup = true,
  }: {
    dir: string;
    target: string;
    project?: boolean;
    dryRun?: boolean;
    backup?: boolean;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => catalogFor(dir, { ...io, now }),
      (catalog, io) =>
        alongside(
          paths,
          io,
          dryRun,
          catalog.scopeFor("remove", [target], { project }),
          () =>
            catalog.remove([target], { project, dryRun, backup, yes: !dryRun })
        )
    );
    return {
      ok: code === 0,
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing changed\./, "")
        .trim(),
    };
  };
  // CLAUDE.md and rule files (src/lib/rules.ts): delete after a copy to the backups. Preview with dryRun.
  const removeRule = async ({
    dir,
    target,
    dryRun = false,
    backup = true,
  }: {
    dir: string;
    target: string;
    dryRun?: boolean;
    backup?: boolean;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => createRules(paths, { ...io, now }),
      (rules, io) =>
        alongside(paths, io, dryRun, rules.scopeFor(target), () =>
          rules.remove(target, { dryRun, backup })
        )
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };

  // Plugin enable/disable: the engine's own preview (dry run), then, after an explicit y, backup + write + verify.
  const toggleFor = (dir: string, io: Io) =>
    createPluginToggle(makePaths(dir), { ...io, now });
  const previewPlugin = async ({
    dir,
    id,
    enable,
  }: {
    dir: string;
    id: string;
    enable: boolean;
  }): Promise<Preview> => {
    const { code, lines } = await capture(
      (io) => toggleFor(dir, io),
      (toggle) => toggle.run({ name: id, enable, path: dir, dryRun: true })
    );
    const text = lines
      .join("\n")
      .replace(/\n?Dry run: nothing written\./, "")
      .trim();
    return {
      appliable:
        code === 0 && lines.some((line) => line.startsWith("[plugin-toggle]")),
      text,
    };
  };
  const applyPlugin = async ({
    dir,
    id,
    enable,
  }: {
    dir: string;
    id: string;
    enable: boolean;
  }): Promise<Outcome> => {
    const { code, lines } = await capture(
      (io) => toggleFor(dir, io),
      (toggle) => toggle.run({ name: id, enable, path: dir, yes: true })
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };

  // Plugin install/uninstall through `claude plugin` (src/lib/plugin-install.ts): the engine's dry run, then after y the command.
  const installFor = (dir: string, io: Io) =>
    createPluginInstall(makePaths(dir), { ...io, now });
  const previewPluginInstall = async ({
    dir,
    action,
    name,
    scope,
  }: Omit<PluginInstallArgs, "path"> & { dir: string }): Promise<Preview> => {
    const { code, lines } = await capture(
      (io) => installFor(dir, io),
      (install) => install.run({ action, name, scope, path: dir, dryRun: true })
    );
    return {
      appliable:
        code === 0 && lines.some((line) => line.startsWith("[plugin-install]")),
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing written\./, "")
        .trim(),
    };
  };
  const applyPluginInstall = async ({
    dir,
    action,
    name,
    scope,
  }: Omit<PluginInstallArgs, "path"> & { dir: string }): Promise<Outcome> => {
    const { code, lines } = await capture(
      (io) => installFor(dir, io),
      (install) => install.run({ action, name, scope, path: dir, yes: true })
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };

  // User-scope MCP servers: park (claude mcp remove, config saved first) and add back. Preview = the engine's dry run.
  const mcpFor = (dir: string, io: Io) =>
    createMcpToggle(makePaths(dir), { ...io, now });
  const previewMcp = async ({
    dir,
    name,
    enable,
  }: {
    dir: string;
    name: string;
    enable: boolean;
  }): Promise<Preview> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => mcpFor(dir, io),
      (toggle, io) =>
        alongside(
          paths,
          io,
          true,
          toggle.scopeFor(enable ? "enable" : "disable", name),
          () => toggle.run({ name, enable, path: dir, dryRun: true })
        )
    );
    return {
      appliable:
        code === 0 && lines.some((line) => line.startsWith("[mcp-toggle]")),
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing written\./, "")
        .trim(),
    };
  };
  const previewMcpRemove = async ({
    dir,
    name,
  }: {
    dir: string;
    name: string;
  }): Promise<Preview> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => mcpFor(dir, io),
      (toggle, io) =>
        alongside(paths, io, true, toggle.scopeFor("remove", name), () =>
          toggle.remove({ name, path: dir, dryRun: true })
        )
    );
    return {
      appliable: code === 0 && lines.length > 0,
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing written\./, "")
        .trim(),
    };
  };
  const applyMcpRemove = async ({
    dir,
    name,
  }: {
    dir: string;
    name: string;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => mcpFor(dir, io),
      (toggle, io) =>
        alongside(paths, io, false, toggle.scopeFor("remove", name), () =>
          toggle.remove({ name, path: dir, yes: true })
        )
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };
  const applyMcp = async ({
    dir,
    name,
    enable,
  }: {
    dir: string;
    name: string;
    enable: boolean;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => mcpFor(dir, io),
      (toggle, io) =>
        alongside(
          paths,
          io,
          false,
          toggle.scopeFor(enable ? "enable" : "disable", name),
          () => toggle.run({ name, enable, path: dir, yes: true })
        )
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };

  // Hooks in settings files: turn off (parked), on, remove. Preview = the engine's dry run.
  const hookFor = (dir: string, io: Io) =>
    createHookToggle(makePaths(dir), { ...io, now });
  const previewHook = async ({
    dir,
    selector,
    action,
    scope,
  }: HookCall): Promise<Preview> => {
    const { code, lines } = await capture(
      (io) => hookFor(dir, io),
      (hooks) => hooks.run({ selector, action, scope, path: dir, dryRun: true })
    );
    return {
      appliable:
        code === 0 &&
        lines.some(
          (line) =>
            line.startsWith("[hook-toggle]") || line.startsWith("would delete")
        ),
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing written\./, "")
        .trim(),
    };
  };
  const applyHook = async ({
    dir,
    selector,
    action,
    scope,
  }: HookCall): Promise<Outcome> => {
    const { code, lines } = await capture(
      (io) => hookFor(dir, io),
      (hooks) => hooks.run({ selector, action, scope, path: dir, yes: true })
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };

  // MCP add (user via claude mcp add-json, project via .mcp.json) and set (env/args of a user server).
  const editFor = (dir: string, io: Io) =>
    createMcpEdit(makePaths(dir), { ...io, now });
  const runEdit = async (
    dir: string,
    dryRun: boolean,
    scope: ReconcileScope,
    call: (edit: ReturnType<typeof editFor>) => Promise<number>
  ) => {
    const paths = makePaths(dir);
    const { code, lines } = await capture(
      (io) => editFor(dir, io),
      (edit, io) => alongside(paths, io, dryRun, scope, () => call(edit))
    );
    const text = lines
      .join("\n")
      .replace(/\n?Dry run: nothing written\./, "")
      .trim();
    return { code, lines, text };
  };
  const previewMcpEdit = async (
    dir: string,
    scope: ReconcileScope,
    call: (edit: ReturnType<typeof editFor>) => Promise<number>
  ): Promise<Preview> => {
    const { code, lines, text } = await runEdit(dir, true, scope, call);
    return {
      appliable:
        code === 0 && lines.some((line) => line.startsWith("[mcp-edit]")),
      text,
    };
  };
  const applyMcpEdit = async (
    dir: string,
    dryRun: boolean | undefined,
    scope: ReconcileScope,
    call: (edit: ReturnType<typeof editFor>) => Promise<number>
  ): Promise<Outcome> => {
    const { code, text } = await runEdit(dir, Boolean(dryRun), scope, call);
    return { ok: code === 0, text };
  };
  // Only a user-scope server is an agent item; set always is one.
  const addScope = (
    name: string | undefined,
    scope?: string
  ): ReconcileScope =>
    name !== undefined && (scope ?? "user") === "user"
      ? [{ kind: "mcp", name, after: "present" }]
      : [];
  const setScope = (name: string | undefined): ReconcileScope =>
    name === undefined ? [] : [{ kind: "mcp", name, after: "present" }];
  const previewMcpAdd = ({ dir, ...args }: McpAddCall) =>
    previewMcpEdit(dir, addScope(args.name, args.scope), (edit) =>
      edit.add({ ...args, path: dir, dryRun: true, yes: false })
    );
  const applyMcpAdd = ({ dir, dryRun, ...args }: McpAddCall) =>
    applyMcpEdit(dir, dryRun, addScope(args.name, args.scope), (edit) =>
      edit.add({ ...args, path: dir, dryRun, yes: !dryRun })
    );
  const previewMcpSet = ({ dir, ...args }: McpSetCall) =>
    previewMcpEdit(dir, setScope(args.name), (edit) =>
      edit.set({ ...args, path: dir, dryRun: true, yes: false })
    );
  const applyMcpSet = ({ dir, dryRun, ...args }: McpSetCall) =>
    applyMcpEdit(dir, dryRun, setScope(args.name), (edit) =>
      edit.set({ ...args, path: dir, dryRun, yes: !dryRun })
    );

  // Turn a coding agent on or off (harness-toggle.ts): it gets Claude's skills, or agentry's links are taken back.
  const harness =
    (dryRun: boolean) =>
    async ({ dir, id, on }: { dir: string; id: string; on: boolean }) => {
      const { code, lines } = await capture(
        (io) => createHarnessToggle(makePaths(dir), { ...io, now }),
        (toggle) =>
          toggle.run({ names: [id], on, path: dir, dryRun, yes: !dryRun })
      );
      return { code, text: lines.join("\n").trim() };
    };
  const previewHarness = async (
    input: Parameters<ReturnType<typeof harness>>[0]
  ): Promise<Preview> => {
    const { code, text } = await harness(true)(input);
    return { appliable: code === 0, text };
  };
  const applyHarness = async (
    input: Parameters<ReturnType<typeof harness>>[0]
  ): Promise<Outcome> => {
    const { code, text } = await harness(false)(input);
    // The steps were in the preview; a success needs only its last line ("Codex is on; ...").
    return {
      ok: code === 0,
      text: code === 0 ? (text.split("\n").at(-1) ?? text) : text,
    };
  };

  const stepsOf = (planned: { edits: unknown[]; commands: unknown[] }) =>
    planned.edits.length + planned.commands.length;

  // Dry-run preview of one finding's fix: the engine's own masked diff. Nothing is written.
  const previewFix = async ({
    dir,
    finding,
  }: {
    dir: string;
    finding: Finding;
  }) => {
    const paths = makePaths(dir);
    const key = findingKey(finding);
    const include = (item: Finding) => findingKey(item) === key;
    const planned = fixFor(paths, {
      out: () => undefined,
      err: () => undefined,
    }).plan(dir, {
      include,
      asked: true,
    });
    const { lines } = await capture(
      (io) => fixFor(paths, io),
      (fix) => fix.run({ path: dir, dryRun: true, include, asked: true })
    );
    const steps = stepsOf(planned);
    const text = lines
      .join("\n")
      .replace(/\n?Dry run: nothing written\./, "")
      .trim();
    return {
      appliable: steps > 0 && planned.failures.length === 0,
      steps,
      text:
        steps === 0 && !/no fix:/.test(text)
          ? `${text}\nNo automatic fix is registered for this finding.`.trim()
          : text,
    };
  };

  // Only called after an explicit confirm keypress. Backs up, writes and verifies through the Phase 5 engine.
  const applyFix = async ({
    dir,
    finding,
  }: {
    dir: string;
    finding: Finding;
  }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const key = findingKey(finding);
    const before = setsSnapshot(paths);
    const { code, lines } = await capture(
      (io) => fixFor(paths, io),
      (fix, io) =>
        alongside(
          paths,
          io,
          false,
          () => scopeSince(paths, before),
          () =>
            fix.run({
              path: dir,
              yes: true,
              include: (item: Finding) => findingKey(item) === key,
              asked: true,
            })
        )
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };

  const undoFor = (paths: Paths, io: Io) =>
    createFixUndo(paths, { ...io, now });

  const previewUndo = async ({ dir }: { dir: string }): Promise<Preview> => {
    const { code, lines } = await capture(
      (io) => undoFor(makePaths(dir), io),
      (undo) => undo.run({ dryRun: true })
    );
    return {
      appliable:
        code === 0 &&
        lines.some((line) => /^ {2}(restore|delete|link) /.test(line)),
      text: lines
        .join("\n")
        .replace(/\n?Dry run: nothing restored\./, "")
        .trim(),
    };
  };

  const applyUndo = async ({ dir }: { dir: string }): Promise<Outcome> => {
    const paths = makePaths(dir);
    const before = setsSnapshot(paths);
    const { code, lines } = await capture(
      (io) => undoFor(paths, io),
      (undo, io) =>
        alongside(
          paths,
          io,
          false,
          () => scopeSince(paths, before),
          () => undo.run({ yes: true })
        )
    );
    return { ok: code === 0, text: lines.join("\n").trim() };
  };

  return {
    load,
    refreshUsage,
    openFile,
    toggleShelf,
    shelveSkill,
    unshelveSkill,
    removeSkill,
    promoteSkill,
    demoteSkill,
    restoreBackup,
    pruneBackups,
    refreshCatalog,
    addFromCatalog,
    updateFromCatalog,
    removeAgent,
    removeRule,
    previewPlugin,
    applyPlugin,
    previewPluginInstall,
    applyPluginInstall,
    previewMcp,
    applyMcp,
    previewMcpRemove,
    applyMcpRemove,
    previewMcpAdd,
    applyMcpAdd,
    previewMcpSet,
    applyMcpSet,
    previewHook,
    applyHook,
    previewHarness,
    applyHarness,
    previewFix,
    applyFix,
    previewUndo,
    applyUndo,
  };
};
