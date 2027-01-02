// `agentry harness on|off`: give a coding agent Claude's user skills, instructions and MCP servers, or take them back.
// The choice is kept in harnesses.json (harness-choices.ts), so `agentry sync` and every later skill change follow it. Turning one off removes
// only what agentry wrote, and links only from a folder no other agent that is on still reads.
// Exit codes: 0 done, previewed, declined or already so; 1 refused or a write failed; 2 no such agent.

import { basename } from "node:path";
import { createInterface } from "node:readline/promises";
import { claudeUserServers } from "./copilot-mcp.js";
import { readChoices, writeChoices } from "./harness-choices.js";
import { createHarnesses } from "./harness-detect.js";
import {
  createInstructions,
  type InstructionsTarget,
  instructionsDrift,
  instructionsStates,
  instructionsTarget,
  overrideFile,
} from "./harness-instructions.js";
import {
  createHarnessMcp,
  type HarnessMcpTranslation,
  harnessMcpDrift,
  harnessMcpNotes,
  harnessMcpStates,
  type McpTarget,
  mcpTarget,
  sameHarnessMcp,
  translateHarnessMcp,
} from "./harness-mcp.js";
import {
  canTurn,
  createSkillLinks,
  isClaudeFolder,
  linkDir,
  type SkillTarget,
  skillLinkDrift,
  skillLinkStates,
  skillTargets,
} from "./harness-skills.js";
import { HARNESSES, type Harness } from "./harnesses.js";
import { messages } from "./messages.js";
import type { Paths } from "./paths.js";
import type { FixOptions } from "./types.js";

const { core, harness: text, reconcile } = messages();
const words = text.toggle;

export interface HarnessToggleArgs {
  /** Every installed one that can be turned on, or every one that is on. */
  all?: boolean;
  dryRun?: boolean;
  names?: string[];
  on: boolean;
  path?: string;
  yes?: boolean;
}

interface Step {
  agent: string;
  item: string;
  run: (
    on: boolean,
    io: FixOptions,
    args: { path?: string; yes: boolean }
  ) => Promise<number>;
}

/** What will be done, and the lines that say so. */
interface Plan {
  lines: string[];
  steps: Step[];
}

// By id or name, or a start of the id that fits only one ("hermes").
const findHarness = (name: string): Harness | undefined => {
  const wanted = name.trim().toLowerCase();
  const exact = HARNESSES.find(
    (item) => item.id === wanted || item.name.toLowerCase() === wanted
  );
  const starts = HARNESSES.filter((item) => item.id.startsWith(wanted));
  return exact ?? (wanted && starts.length === 1 ? starts[0] : undefined);
};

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

export const createHarnessToggle = (
  paths: Paths,
  {
    out = console.log,
    err = console.error,
    confirm = defaultConfirm,
    isTTY = () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
    ...options
  }: FixOptions = {}
) => {
  const tilde = (file: string): string => file.replace(`${paths.home}/`, "~/");
  const linkStep = (name: string, target: SkillTarget): Step => ({
    agent: target.label,
    item: `skill/${name}`,
    run: (on, io, args) => {
      const links = createSkillLinks(paths, target, io);
      return on
        ? links.share({ name, ...args })
        : links.unshare({ name, ...args });
    },
  });
  const sectionStep = (target: InstructionsTarget): Step => ({
    agent: target.name,
    item: `instructions/${basename(target.file)}`,
    run: (on, io, args) => {
      const section = createInstructions(paths, target, io);
      return on ? section.share(args) : section.unshare(args);
    },
  });

  const serverStep = (name: string, target: McpTarget): Step => ({
    agent: target.name,
    item: `mcp/${name}`,
    run: (on, io, args) => {
      const servers = createHarnessMcp(paths, target, io);
      return on
        ? servers.share({ name, ...args })
        : servers.unshare({ name, ...args });
    },
  });

  // One entry per MCP server in each one's own file.
  const planServers = (
    changing: Harness[],
    on: boolean,
    { steps, lines }: Plan
  ): void => {
    for (const target of changing.flatMap(
      (item) => mcpTarget(paths, item) ?? []
    )) {
      const step = (name: string, verb: string) => {
        steps.push(serverStep(name, target));
        lines.push(
          reconcile.step(target.name, verb, reconcile.kinds.mcp, name)
        );
      };
      if (!on) {
        for (const item of harnessMcpDrift(paths, target)) {
          if (item.idle || item.why === messages().sync.drift.missing) {
            continue;
          }
          // Out of date is still agentry's to remove, also when Claude's cannot be shared any more.
          if (item.why === undefined || item.drift === "outdated") {
            step(item.name, reconcile.verbs.remove);
          } else {
            lines.push(
              reconcile.left(target.name, `mcp/${item.name}`, item.why)
            );
          }
        }
        continue;
      }
      const servers = claudeUserServers(paths);
      const added: HarnessMcpTranslation[] = [];
      for (const { name, state, why } of harnessMcpStates(paths, target)) {
        const id = `mcp/${name}`;
        if (state === "other" && !sameHarnessMcp(paths, target, name)) {
          lines.push(reconcile.left(target.name, id, why ?? ""));
        } else if (state === "notShared") {
          const made = translateHarnessMcp(target, name, servers[name]);
          if ("error" in made) {
            lines.push(reconcile.skipped(target.name, id, made.error));
          } else {
            step(name, reconcile.verbs.add);
            added.push(made);
          }
        }
      }
      lines.push(...harnessMcpNotes(target.name, added));
    }
  };

  const planLinks = (
    changing: Harness[],
    on: boolean,
    next: SkillTarget[],
    { steps, lines }: Plan
  ): void => {
    // The folders the changing agents read: links to add when on; links to take back when off and nobody else reads it.
    const dirs = new Set(changing.map((item) => linkDir(paths, item)));
    for (const dir of dirs) {
      const mine = changing.filter((item) => linkDir(paths, item) === dir);
      const label = mine.map((item) => item.name).join(", ");
      const target = { dir, id: "", label, names: [] };
      if (isClaudeFolder(paths, dir)) {
        if (on) {
          lines.push(words.isClaudes(label));
        }
        continue;
      }
      if (on) {
        for (const item of skillLinkStates(paths, target)) {
          if (item.state === "notShared") {
            steps.push(linkStep(item.name, target));
            lines.push(
              reconcile.step(label, reconcile.verbs.link, "skill", item.name)
            );
          } else if (item.state === "other") {
            lines.push(
              reconcile.left(label, `skill/${item.name}`, item.why ?? "")
            );
          }
        }
        continue;
      }
      if (next.some((item) => item.dir === dir)) {
        lines.push(words.stillNeeded(label));
        continue;
      }
      for (const item of skillLinkDrift(paths, target)) {
        if (item.why === undefined && !item.idle) {
          steps.push(linkStep(item.name, target));
          lines.push(
            reconcile.step(label, reconcile.verbs.unlink, "skill", item.name)
          );
        } else if (item.why !== undefined) {
          lines.push(reconcile.left(label, `skill/${item.name}`, item.why));
        }
      }
    }
  };

  // The section in each one's own instructions file.
  const planSections = (
    changing: Harness[],
    on: boolean,
    { steps, lines }: Plan
  ): void => {
    for (const item of changing) {
      const target = instructionsTarget(paths, item);
      if (!target) {
        continue;
      }
      const step = (verb: string) => {
        steps.push(sectionStep(target));
        lines.push(
          reconcile.step(
            target.name,
            verb,
            reconcile.kinds.instructions,
            tilde(target.file)
          )
        );
      };
      const [drift] = instructionsDrift(paths, target);
      const [state] = instructionsStates(paths, target);
      const why =
        drift?.why ?? (state?.state === "other" ? state.why : undefined);
      const id = `instructions/${basename(target.file)}`;
      if (on) {
        if (state?.state === "notShared") {
          step(reconcile.verbs.write);
        } else if (drift?.drift === "outdated") {
          step(reconcile.verbs.refresh);
        } else if (why !== undefined) {
          lines.push(reconcile.left(target.name, id, why));
        }
        const override = overrideFile(paths, item);
        if (override) {
          lines.push(words.override(item.name, tilde(override)));
        }
      } else if (drift && !drift.idle) {
        if (drift.why === undefined) {
          step(reconcile.verbs.remove);
        } else if (drift.why !== messages().sync.drift.missing) {
          lines.push(reconcile.left(target.name, id, drift.why));
        }
      }
    }
  };

  const cannotTurn = (item: Harness): string => {
    if (item.id === "claude-code") {
      return words.source(item.name);
    }
    return item.readsClaudeInstructions
      ? words.readsClaude(item.name)
      : words.alwaysOn(item.name);
  };

  const run = async ({
    all = false,
    dryRun = false,
    names = [],
    on,
    path,
    yes = false,
  }: HarnessToggleArgs): Promise<number> => {
    const choices = readChoices(paths);
    const found = createHarnesses(paths, { out: () => undefined }).entries(
      path
    );
    const chosen: Harness[] = [];
    for (const name of names) {
      const item = findHarness(name);
      if (!item) {
        err(words.unknown(name));
        return 2;
      }
      const why = canTurn(item)
        ? on && !found.some(({ id }) => id === item.id)
          ? words.notFound(item.name)
          : undefined
        : cannotTurn(item);
      if (why !== undefined) {
        err(core.refused(why));
        return 1;
      }
      chosen.push(item);
    }
    if (all) {
      chosen.push(
        ...HARNESSES.filter(
          (item) =>
            canTurn(item) &&
            (on
              ? found.some(
                  ({ id, state }) => id === item.id && state === "installed"
                )
              : choices.on.includes(item.id))
        )
      );
    }
    const changing = chosen.filter(
      (item) => choices.on.includes(item.id) !== on
    );
    if (changing.length === 0) {
      out(
        chosen.length === 0
          ? words.noneToTurn(on)
          : words.already(chosen.map((item) => item.name).join(", "), on)
      );
      return 0;
    }
    const ids = new Set(changing.map((item) => item.id));
    const nextOn = on
      ? [...choices.on, ...ids]
      : choices.on.filter((id) => !ids.has(id));

    const plan: Plan = { steps: [], lines: [] };
    planLinks(
      changing.filter((item) => !item.readsClaudeSkills),
      on,
      skillTargets(paths, { on: nextOn }),
      plan
    );
    planSections(changing, on, plan);
    planServers(changing, on, plan);
    const { steps, lines } = plan;
    const title = changing.map((item) => item.name).join(", ");
    out(words.turn(title, on, steps.length));
    for (const line of lines) {
      out(line);
    }
    if (on) {
      for (const item of changing.filter(({ editsSkills }) => editsSkills)) {
        out(words.editsSkills(item.name));
      }
    }
    if (dryRun) {
      return 0;
    }
    if (!yes) {
      if (!isTTY()) {
        out(reconcile.rerun);
        return 0;
      }
      if (!(await confirm(words.confirm(title, on)))) {
        out(reconcile.declined);
        return 0;
      }
    }

    // On is saved first and off last, so that after a failed write the same command, or a sync, finishes the job.
    const save = () => writeChoices(paths, { ...choices, on: nextOn });
    if (on) {
      save();
    }
    let failed = 0;
    const io = {
      ...options,
      origin: "reconcile",
      out: () => undefined,
      err,
    };
    const args = { yes: true, ...(path !== undefined && { path }) };
    for (const step of steps) {
      const code = await step.run(on, io, args);
      if (code !== 0) {
        failed += 1;
        err(reconcile.failed(step.agent, step.item));
      }
    }
    if (failed > 0) {
      return 1;
    }
    if (!on) {
      save();
    }
    out(words.done(title, on, steps.length));
    return 0;
  };

  return { run };
};
