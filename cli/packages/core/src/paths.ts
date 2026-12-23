// Every path the CLI touches resolves here, so tests can redirect it with CLAUDE_CONFIG_DIR / AGENTRY_HOME.
// AGENTRY_HOME replaces the home directory (default: the OS home); CLAUDE_CONFIG_DIR replaces <home>/.claude.
// Facts behind the Claude Code paths: cli/docs/claude-config-sources.md.

import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const runGit = (args: string[], cwd: string): string =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();

export interface PathsOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export type Paths = ReturnType<typeof createPaths>;

export const createPaths = ({
  env = process.env,
  cwd = process.cwd(),
}: PathsOptions = {}) => {
  // Each git answer is kept for the life of this object: one command, or one load of a UI. A git call takes about 10 ms, and
  // the readers ask for the same root many times.
  const answers = new Map<string, { value: string } | { error: unknown }>();
  const git = (args: string[], dir: string): string => {
    const key = `${dir}\0${args.join(" ")}`;
    if (!answers.has(key)) {
      try {
        answers.set(key, { value: runGit(args, dir) });
      } catch (error) {
        answers.set(key, { error });
      }
    }
    const answer = answers.get(key) as { value: string } | { error: unknown };
    if ("error" in answer) {
      throw answer.error;
    }
    return answer.value;
  };
  const home = env.AGENTRY_HOME || homedir();
  const configDir = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
  // GitHub Copilot's home; COPILOT_HOME moves it. Facts: cli/docs/copilot-config-sources.md.
  const copilotDir = env.COPILOT_HOME || join(home, ".copilot");
  // OpenCode's global config directory; XDG_CONFIG_HOME moves it. OPENCODE_CONFIG_DIR is an extra search dir, not this
  // one. Facts: cli/docs/opencode-support.md.
  const opencodeDir =
    env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.length > 0
      ? join(env.XDG_CONFIG_HOME, "opencode")
      : join(home, ".config", "opencode");

  // OpenCode's database, for `agentry usage`; only ever read. OPENCODE_DB is relative to the data directory.
  const opencodeDb = resolve(
    env.XDG_DATA_HOME || join(home, ".local", "share"),
    "opencode",
    env.OPENCODE_DB || "opencode.db"
  );
  const projectRoot = (dir: string = cwd): string => {
    try {
      return git(["rev-parse", "--show-toplevel"], dir);
    } catch {
      return dir;
    }
  };

  // The key of a project's entry in .claude.json: the main checkout's root, also from a worktree or a subfolder.
  const repoKey = (dir: string = cwd): string => {
    try {
      const common = git(
        ["rev-parse", "--path-format=absolute", "--git-common-dir"],
        dir
      );
      return basename(common) === ".git" ? dirname(common) : projectRoot(dir);
    } catch {
      return dir;
    }
  };

  // In a worktree .git is a file, so ask git where info/exclude lives; undefined outside a git repo.
  const excludeFile = (root: string): string | undefined => {
    try {
      return resolve(
        root,
        git(["rev-parse", "--git-path", "info/exclude"], root)
      );
    } catch {
      return undefined;
    }
  };

  return {
    home,
    configDir,
    copilotDir,
    opencodeDir,
    opencodeDb,
    // Copilot also reads personal skills here, unless COPILOT_HOME is not the default.
    agentsSkillsDir: join(home, ".agents", "skills"),
    // False when COPILOT_HOME points away from <home>/.copilot (then ~/.agents/skills is not loaded).
    copilotDefaultHome: copilotDir === join(home, ".copilot"),
    shelfDir: join(configDir, "skill-shelf"),
    cacheDir: join(configDir, "cache", "agentry"),
    // Parked user-scope MCP servers (agentry mcp disable): full configs, secrets included, mode 0600. See src/lib/mcp-toggle.ts.
    parkedMcp: join(configDir, "agentry", "parked-mcp.json"),
    // Hooks turned off with agentry hook disable: the raw hook entries, mode 0600. See src/lib/hook-toggle.ts.
    parkedHooks: join(configDir, "agentry", "parked-hooks.json"),
    // What agentry shared with Copilot (links, generated files, MCP entries), so it removes only its own. See copilot-share.ts.
    copilotShares: join(configDir, "agentry", "copilot-shares.json"),
    // What agentry shared with OpenCode (MCP entries so far), same version-1 store shape. See opencode-share.ts.
    opencodeShares: join(configDir, "agentry", "opencode-shares.json"),
    // Skill links agentry made for the other coding agents, and which of those are on. See harness-skills.ts, harness-choices.ts.
    skillLinks: join(configDir, "agentry", "skill-links.json"),
    // The MCP servers agentry added to their files. See harness-mcp.ts.
    harnessMcp: join(configDir, "agentry", "harness-mcp.json"),
    // The instruction sections agentry wrote for them. See harness-instructions.ts.
    harnessInstructions: join(configDir, "agentry", "instructions.json"),
    harnessChoices: join(configDir, "agentry", "harnesses.json"),
    // setup.sh's record of what it installed (scripts/setup-manifest.mjs); agentry only reads it.
    installManifest: join(configDir, "agentry", "install-manifest.json"),
    backupsDir: join(configDir, "backups", "agentry"),
    // With CLAUDE_CONFIG_DIR set, Claude Code keeps .claude.json inside it rather than in the home directory.
    claudeJson: env.CLAUDE_CONFIG_DIR
      ? join(configDir, ".claude.json")
      : join(home, ".claude.json"),
    pluginsDir: env.CLAUDE_CODE_PLUGIN_CACHE_DIR || join(configDir, "plugins"),
    // Where managed (enterprise) Claude Code settings live; AGENTRY_MANAGED_DIR redirects it for tests.
    managedDir:
      env.AGENTRY_MANAGED_DIR ||
      (process.platform === "darwin"
        ? "/Library/Application Support/ClaudeCode"
        : "/etc/claude-code"),
    desktopDir: join(home, "Library", "Application Support", "Claude"),
    projectRoot,
    repoKey,
    excludeFile,
  };
};
