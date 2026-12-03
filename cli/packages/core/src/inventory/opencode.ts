// Lists what OpenCode loads for a folder: instruction sources, MCP servers, agents and skills.
// Sources, precedence and the phase plan: cli/docs/opencode-support.md. Read-only; secrets are masked.
// OpenCode reads .claude/skills and .agents/skills itself; those entries are marked `native`.

import {
  type Dirent,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { frontmatter } from "../agents.js";
import {
  maskArgs,
  maskCommand,
  maskHeader,
  maskMap,
  maskUrl,
} from "../mask.js";
import type { Paths } from "../paths.js";
import type {
  OpenCodeAgent,
  OpenCodeInstruction,
  OpenCodeInventory,
  OpenCodeMcpServer,
  OpenCodeSkill,
  ReadError,
} from "../types.js";
import {
  isObject,
  list,
  looksLikeMcpServer,
  readJsonc,
  uniqueErrors,
} from "./common.js";
import { inspectSkillFolder } from "./skills.js";

type Scope = "user" | "repo";

const object = (value: unknown): Record<string, unknown> =>
  isObject(value) ? value : {};

const text = (file: string): string => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

// Files under `dir` (recursively) whose name ends in `suffix`, sorted.
const filesWith = (dir: string, suffix: string): string[] => {
  let entries: Dirent[];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .flatMap((entry) =>
      entry.isDirectory()
        ? filesWith(join(dir, entry.name), suffix)
        : entry.name.endsWith(suffix)
          ? [join(dir, entry.name)]
          : []
    )
    .sort();
};

// The config file OpenCode reads in a directory: opencode.json first, then opencode.jsonc (both may carry comments).
const configFileIn = (dir: string): string | undefined =>
  ["opencode.json", "opencode.jsonc"]
    .map((name) => join(dir, name))
    .find(existsSync);

// Servers sit under mcp.servers (V2) or directly under mcp (V1); keep the shape that is already there.
const mcpShape = (
  json: Record<string, unknown>
): { entries: Record<string, unknown>; shape: "v1" | "v2" | "none" } => {
  const block = object(json.mcp);
  if (isObject(block.servers)) {
    return { entries: block.servers, shape: "v2" };
  }
  const entries = Object.fromEntries(
    Object.entries(block).filter(([, value]) => looksLikeMcpServer(value))
  );
  return {
    entries,
    shape: Object.keys(entries).length > 0 ? "v1" : "none",
  };
};

// The command and args of a local server: V2 keeps them in one array, V1 in command + args.
const commandParts = (
  raw: Record<string, unknown>
): { args?: string[]; command?: string } => {
  if (Array.isArray(raw.command)) {
    const parts = raw.command.filter(
      (part): part is string => typeof part === "string"
    );
    const [command, ...args] = parts;
    return {
      ...(command === undefined ? {} : { command }),
      ...(args.length > 0 ? { args } : {}),
    };
  }
  if (typeof raw.command === "string") {
    const args = list(raw.args).filter(
      (value): value is string => typeof value === "string"
    );
    return {
      command: raw.command,
      ...(args.length > 0 ? { args } : {}),
    };
  }
  return {};
};

const instructionFile = (value: string): string =>
  /^https?:\/\//i.test(value) ? maskUrl(value) : value;

export const createOpenCodeReader = (
  paths: Pick<
    Paths,
    | "agentsSkillsDir"
    | "configDir"
    | "home"
    | "opencodeDir"
    | "projectRoot"
    | "shelfDir"
  >
) => {
  const read = ({
    cwd = process.cwd(),
  }: {
    cwd?: string;
  } = {}): OpenCodeInventory => {
    const errors: ReadError[] = [];
    const oc = paths.opencodeDir;
    const root = paths.projectRoot(resolve(cwd));

    const userConfig = configFileIn(oc);
    const repoConfig = [
      join(root, ".opencode", "opencode.json"),
      join(root, ".opencode", "opencode.jsonc"),
      join(root, "opencode.json"),
      join(root, "opencode.jsonc"),
    ].find(existsSync);
    const userJson = object(userConfig ? readJsonc(userConfig, errors) : {});
    const repoJson = object(repoConfig ? readJsonc(repoConfig, errors) : {});

    const instructions: OpenCodeInstruction[] = [];
    const seen = new Set<string>();
    const addInstruction = (
      file: string,
      scope: Scope,
      source: OpenCodeInstruction["source"]
    ): void => {
      const key = file.startsWith("http")
        ? file
        : resolve(
            file.startsWith("~/") ? join(paths.home, file.slice(2)) : file
          );
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      instructions.push({ file, scope, source });
    };
    const addConfigInstructions = (
      json: Record<string, unknown>,
      scope: Scope
    ): void => {
      for (const value of list(json.instructions)) {
        if (typeof value === "string" && value.length > 0) {
          addInstruction(instructionFile(value), scope, "config");
        }
      }
    };
    addConfigInstructions(userJson, "user");
    addConfigInstructions(repoJson, "repo");

    const userAgents = join(oc, "AGENTS.md");
    if (existsSync(userAgents)) {
      addInstruction(userAgents, "user", "agents");
    } else {
      const claudeMd = join(paths.configDir, "CLAUDE.md");
      if (existsSync(claudeMd)) {
        addInstruction(claudeMd, "user", "claude");
      }
    }
    const repoAgents = join(root, "AGENTS.md");
    const nestedAgents = join(root, ".opencode", "AGENTS.md");
    if (existsSync(repoAgents)) {
      addInstruction(repoAgents, "repo", "agents");
    }
    if (existsSync(nestedAgents)) {
      addInstruction(nestedAgents, "repo", "agents");
    }
    if (!existsSync(repoAgents)) {
      const claudeMd = join(root, "CLAUDE.md");
      if (existsSync(claudeMd)) {
        addInstruction(claudeMd, "repo", "claude");
      }
    }

    const mcp: OpenCodeMcpServer[] = [];
    const addServers = (
      json: Record<string, unknown>,
      file: string,
      scope: Scope
    ): void => {
      const { entries } = mcpShape(json);
      for (const [name, value] of Object.entries(entries)) {
        const raw = object(value);
        const { command, args } = commandParts(raw);
        const env = isObject(raw.environment)
          ? raw.environment
          : object(raw.env);
        const server: OpenCodeMcpServer = {
          name,
          scope,
          source: file,
          transport:
            typeof raw.type === "string"
              ? raw.type
              : command === undefined
                ? typeof raw.url === "string"
                  ? "remote"
                  : "unknown"
                : "local",
          disabled: raw.disabled === true,
        };
        if (command !== undefined) {
          server.command = maskCommand(command);
          server.args = maskArgs(args);
        }
        if (raw.url !== undefined) {
          server.url = maskUrl(raw.url);
        }
        if (isObject(env)) {
          server.env = maskMap(env);
        }
        if (isObject(raw.headers)) {
          server.headers = maskMap(raw.headers, maskHeader);
        }
        mcp.push(server);
      }
    };
    if (userConfig) {
      addServers(userJson, userConfig, "user");
    }
    if (repoConfig) {
      addServers(repoJson, repoConfig, "repo");
    }

    const agents: OpenCodeAgent[] = [];
    const addAgents = (dir: string, scope: Scope): void => {
      for (const file of filesWith(dir, ".md")) {
        const rel = relative(dir, file).replaceAll("\\", "/");
        const name =
          frontmatter(text(file)).name?.trim() || rel.slice(0, -".md".length);
        agents.push({ name, scope, source: file });
      }
    };
    addAgents(join(oc, "agents"), "user");
    addAgents(join(root, ".opencode", "agents"), "repo");

    const skills: OpenCodeSkill[] = [];
    const taken = new Set<string>();
    const addSkills = (dir: string, scope: Scope, native: boolean): void => {
      let names: string[];
      try {
        names = readdirSync(dir).sort();
      } catch {
        return;
      }
      for (const name of names) {
        if (name.startsWith(".")) {
          continue;
        }
        const path = join(dir, name);
        const info = inspectSkillFolder(path, paths.shelfDir);
        if (info) {
          skills.push({
            name,
            scope,
            source: path,
            native,
            shadowed: taken.has(name),
            state: info.kind === "broken" ? "broken" : "ok",
            ...(info.target ? { target: info.target } : {}),
          });
          taken.add(name);
          continue;
        }
        // A single-file skill: <skills dir>/<name>.md.
        if (!name.endsWith(".md")) {
          continue;
        }
        if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
          continue;
        }
        const skillName = name.slice(0, -".md".length);
        skills.push({
          name: skillName,
          scope,
          source: path,
          native,
          shadowed: taken.has(skillName),
          state: "ok",
        });
        taken.add(skillName);
      }
    };
    // Highest precedence first, as OpenCode documents it: .opencode, <config>/skills, then the compatibility folders.
    addSkills(join(root, ".opencode", "skills"), "repo", false);
    addSkills(join(oc, "skills"), "user", false);
    addSkills(join(root, ".agents", "skills"), "repo", true);
    if (join(root, ".claude") !== paths.configDir) {
      addSkills(join(root, ".claude", "skills"), "repo", true);
    }
    addSkills(paths.agentsSkillsDir, "user", true);
    addSkills(join(paths.configDir, "skills"), "user", true);

    const userShape = userConfig ? mcpShape(userJson).shape : "none";
    const repoShape = repoConfig ? mcpShape(repoJson).shape : "none";
    const configFile = userConfig ?? repoConfig;

    return {
      present: existsSync(oc),
      ...(configFile ? { configFile } : {}),
      shape: userShape === "none" ? repoShape : userShape,
      instructions,
      mcp,
      agents,
      skills,
      errors: uniqueErrors(errors),
    };
  };

  return { read };
};
