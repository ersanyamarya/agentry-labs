// `agentry harness on|off`: give a coding agent Claude's user skills, or take agentry's links back. The choice is kept in
// harnesses.json (harness-choices.ts), so `agentry sync` and every later skill change follow it. Turning one off removes
// only links agentry made, and only from a folder no other agent that is on still reads.
// Exit codes: 0 done, previewed, declined or already so; 1 refused or a write failed; 2 no such agent.

import { createInterface } from "node:readline/promises";
import { readChoices, writeChoices } from "./harness-choices.js";
import { createHarnesses } from "./harness-detect.js";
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
        : item.id === "claude-code"
          ? words.source(item.name)
          : item.readsClaudeSkills && item.id !== "opencode"
            ? words.readsClaude(item.name)
            : words.alwaysOn(item.name);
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
    const next = skillTargets(paths, { on: nextOn });

    // The folders the changing agents read: links to add when on; links to take back when off and nobody else reads it.
    const steps: { name: string; target: SkillTarget }[] = [];
    const lines: string[] = [];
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
            steps.push({ name: item.name, target });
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
          steps.push({ name: item.name, target });
          lines.push(
            reconcile.step(label, reconcile.verbs.unlink, "skill", item.name)
          );
        } else if (item.why !== undefined) {
          lines.push(reconcile.left(label, `skill/${item.name}`, item.why));
        }
      }
    }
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
    for (const { name, target } of steps) {
      const links = createSkillLinks(paths, target, {
        ...options,
        origin: "reconcile",
        out: () => undefined,
        err,
      });
      const args = { name, yes: true, ...(path !== undefined && { path }) };
      const code = await (on ? links.share(args) : links.unshare(args));
      if (code !== 0) {
        failed += 1;
        err(reconcile.failed(target.label, `skill/${name}`));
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
