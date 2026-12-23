// Shapes shared by the CLI. Two kinds live here:
//  - files written by Claude Code (settings.json, .claude.json, .mcp.json, installed_plugins.json, hook groups): every field
//    is optional and loosely typed, because Claude tolerates a missing or wrong-typed field and so do the readers; narrow
//    with `isObject`/`list` (inventory/common) before use. Facts: cli/docs/claude-config-sources.md.
//  - what the inventory readers and doctor produce (skills, MCP servers, hooks, plugins, findings), which are strict.

import type { Paths } from "./paths.js";

export type JsonObject = Record<string, unknown>;

/** An unreadable or invalid file, reported by a reader. Never holds file content. */
export interface ReadError {
  message: string;
  source: string;
}

// ---- files written by Claude Code ----

/** One hook entry inside a hook group. */
export interface HookEntry {
  command?: string;
  type?: string;
  [key: string]: unknown;
}

/** `{ matcher?, hooks: [...] }`; the matcher is a tool name pattern and absent means all. */
export interface HookGroup {
  hooks?: unknown;
  matcher?: string;
  [key: string]: unknown;
}

/** `{ Event: [group, ...] }`, the value of `hooks` in settings.json (or a plugin's hooks.json). */
export type HooksConfig = Record<string, unknown>;

/** settings.json / settings.local.json. */
export interface SettingsJson {
  disableAllHooks?: boolean;
  disabledMcpjsonServers?: unknown;
  enableAllProjectMcpServers?: boolean;
  enabledMcpjsonServers?: unknown;
  enabledPlugins?: Record<string, unknown>;
  env?: Record<string, unknown>;
  hooks?: HooksConfig;
  permissions?: {
    allow?: unknown;
    deny?: unknown;
    ask?: unknown;
    [key: string]: unknown;
  };
  statusLine?: { type?: string; command?: string };
  [key: string]: unknown;
}

/** One MCP server entry as written in .mcp.json, .claude.json or a plugin. */
export interface McpServerRaw {
  args?: unknown;
  command?: unknown;
  env?: unknown;
  headers?: unknown;
  type?: string;
  url?: unknown;
  [key: string]: unknown;
}

/** .mcp.json: `{ mcpServers: { name: entry } }`. */
export interface McpJson {
  mcpServers?: Record<string, unknown>;
}

/** A project's entry in .claude.json, keyed by the main checkout root. */
export interface ClaudeProject {
  disabledMcpjsonServers?: unknown;
  disabledMcpServers?: unknown;
  enableAllProjectMcpServers?: boolean;
  enabledMcpjsonServers?: unknown;
  hasTrustDialogAccepted?: boolean;
  mcpServers?: Record<string, unknown>;
  [key: string]: unknown;
}

/** ~/.claude.json (or <CLAUDE_CONFIG_DIR>/.claude.json). */
export interface ClaudeJson {
  mcpServers?: Record<string, unknown>;
  projects?: Record<string, unknown>;
  [key: string]: unknown;
}

/** One install of a plugin in installed_plugins.json. `scope` is user, project or local. */
export interface InstalledPluginEntry {
  installPath?: string;
  projectPath?: string;
  scope?: string;
  version?: string;
  [key: string]: unknown;
}

/** plugins/installed_plugins.json: `{ plugins: { "name@marketplace": [install, ...] } }`. */
export interface InstalledPluginsJson {
  plugins?: Record<string, unknown>;
}

/** <plugin>/.claude-plugin/plugin.json; hooks, mcpServers and skills may be a path, an object or a list. */
export interface PluginManifest {
  hooks?: unknown;
  mcpServers?: unknown;
  skills?: unknown;
  [key: string]: unknown;
}

/** plugins/known_marketplaces.json: `{ name: { source: {...}, installLocation } }`. */
export interface MarketplaceEntry {
  installLocation?: string;
  source?: { source?: string; repo?: string; url?: string; path?: string };
}

// ---- inventory ----

export type Scope = "user" | "project" | "local";

/** A settings file that exists, lowest precedence first. */
export interface SettingsLayer {
  json: SettingsJson;
  scope: Scope;
  source: string;
}

export type SkillKind = "file" | "symlink" | "broken";
export type SkillState = "active" | "broken" | PluginState;

/** How often a loaded skill or MCP server was used in the period of `UsagePeriod`. */
export interface ItemUsage {
  /** When it was added or last linked (ISO); null when nothing on disk says so. */
  addedAt: string | null;
  /** ISO time of the last use in the period; null when none was found. */
  lastUse: string | null;
  /** Added inside the period and not used before that, so there was less time to use it. */
  new: boolean;
  sessions: number;
  uses: number;
}

/** The time the logs cover, and which coding agents they are from. */
export interface UsagePeriod {
  /** The logs are complete from here: later than `from` when older logs are gone. */
  completeFrom: string;
  days: number;
  from: string;
  /** The coding agents whose logs were read. */
  measured: string[];
  /** When the logs were last read. */
  to: string;
}

export interface SkillItem {
  /** Parsed YAML frontmatter of SKILL.md, key to value; absent when the file has none. */
  frontmatter?: Record<string, string>;
  kind: SkillKind;
  name: string;
  plugin?: string;
  scope: "user" | "project" | "plugin";
  shelfGroup?: string;
  source: string;
  state: SkillState;
  target?: string;
  /** Estimated description tokens; null for a broken skill. */
  tokens: number | null;
  /** In `agentry status`, for a loaded skill, once the logs were read. */
  usage?: ItemUsage;
}

export interface SkippedSkills {
  count: number;
  path: string;
  reason: string;
}

export type McpScope =
  | "local"
  | "project"
  | "user"
  | "plugin"
  | "desktop-config"
  | "desktop-extension";
export type McpState =
  | "active"
  | "pending-approval"
  | "rejected"
  | "shadowed"
  | "disabled";

export interface McpServerItem {
  args?: string[];
  command?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  loadsIn: string[];
  name: string;
  plugin?: string;
  scope: McpScope;
  shadowedBy?: { name: string; scope: McpScope; source: string };
  source: string;
  state: McpState;
  transport: string;
  url?: string;
  /** In `agentry status`, for a server that loads here, once the logs were read. */
  usage?: ItemUsage;
}

export type HookState = "active" | "disabled" | "untrusted" | PluginState;

export interface HookItem {
  command?: string;
  event: string;
  id: string;
  matcher: string;
  plugin?: string;
  scope: Scope | "plugin";
  source: string;
  state: HookState;
  type: string;
}

export type PluginState = "active" | "disabled" | "not-here" | "not-installed";

export interface PluginInstall {
  appliesHere: boolean;
  installPath?: string;
  projectPath?: string;
  scope: string;
  version: string;
}

export interface PluginItem {
  enabledBy: { scope: string; source: string; value: boolean };
  id: string;
  installPath?: string;
  installScope?: string;
  installs: PluginInstall[];
  manifestFile?: string;
  marketplace: string;
  name: string;
  state: PluginState;
  version?: string;
}

export interface MarketplaceItem {
  installLocation?: string;
  name: string;
  source: string;
  sourceType: string;
}

// ---- doctor ----

export type Severity = "error" | "warning" | "info";

export interface Finding {
  file: string;
  fix?: string;
  id: string;
  line?: number;
  message: string;
  severity: Severity;
}

// ---- fix engine ----

/** What a fix's `apply` returns: the new file text, a command to run (no shell), or nothing to do. */
export type ApplyResult =
  | string
  | { command: string[]; cwd?: string }
  | null
  | undefined;

/** `file` is absent for a command fix that edits nothing; `apply` gets "" for a missing file and undefined for a non-regular one. */
export interface TextFix {
  apply: (text: string | undefined) => ApplyResult;
  /** Create the missing parent folders when the file is written (off: a missing folder fails the write). */
  createParents?: boolean;
  describe?: () => string;
  file?: string;
  ruleId: string;
}

/** A fix that cannot be made safe: the finding is listed with the reason. */
export interface UnfixableFix {
  ruleId: string;
  unfixable: string;
}

/**
 * A fix on the path itself, which is never resolved through a link (lstat only):
 * - `{ link: target }` creates `file` as a symlink to `target` (nothing may be there; parent folders are created);
 * - `{ unlink: target }` removes the symlink at `file`, only while it still reads `target`;
 * - `{ remove: sha256 }` deletes the regular file at `file`, only while its bytes still hash to `sha256`.
 */
export interface PathFix {
  change: { link: string } | { unlink: string } | { remove: string };
  describe?: () => string;
  file: string;
  ruleId: string;
}

export type Fix = TextFix | UnfixableFix | PathFix;

export interface FixContext {
  cwd: string;
  findings: Finding[];
  paths: Paths;
  project: { cwd: string; root: string };
}

export type FixMaker = (
  finding: Finding,
  ctx: FixContext
) => Fix | Fix[] | undefined;
export type FixRegistry = Record<string, FixMaker>;

/** The slice of the doctor the fix engine uses (a stand-in is injected by plugin/mcp/hook toggles). */
export interface DoctorLike {
  collect: (cwd?: string) => {
    project: { cwd: string; root: string };
    findings: Finding[];
    errors: ReadError[];
  };
}

export interface CommandOutcome {
  error?: string;
  status: number | null;
  stderr: string;
  stdout: string;
}

export type RunCommand = (
  argv: string[],
  options: { cwd: string }
) => CommandOutcome;

/** Injectable dependencies of `createFix`. */
export interface FixOptions {
  confirm?: (question: string) => Promise<boolean>;
  doctor?: () => DoctorLike;
  err?: (text: string) => void;
  fixes?: FixRegistry;
  isTTY?: () => boolean;
  now?: () => Date;
  /** Who made the backup set, written into its manifest (agents-reconcile.ts passes "reconcile"). */
  origin?: string;
  out?: (text: string) => void;
  runCommand?: RunCommand;
}

/** Arguments of `createFix(...).run`. `include` and `label` are for scan --fix. */
export interface FixRunArgs {
  /** The user picked this finding or rule by name, so a fix that never runs on its own may run. */
  asked?: boolean;
  dryRun?: boolean;
  include?: (finding: Finding) => boolean;
  label?: string;
  path?: string;
  yes?: boolean;
}

// What GitHub Copilot loads for a folder. Spec: cli/docs/copilot-config-sources.md ("Reader contract").
export interface CopilotSkill {
  name: string;
  scope: "user" | "repo";
  /** Lost to a same-named skill from a higher-precedence folder. */
  shadowed: boolean;
  /** The skill folder. */
  source: string;
  state: "ok" | "broken";
  /** Where a symlink points. */
  target?: string;
}

export interface CopilotInstruction {
  /** The `applyTo` globs (`paths` in .claude/rules), comma-joined; null when the file names none. */
  applyTo: string | null;
  file: string;
  scope: "user" | "repo";
}

export interface CopilotHook {
  /** Masked. */
  command?: string;
  event: string;
  id: string;
  scope: "user" | "repo";
  source: string;
}

export interface CopilotMcpServer {
  args?: string[];
  command?: string;
  /** Named in disabledMcpServers of the user or repo settings. */
  disabled: boolean;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  name: string;
  /** The user-level source this workspace entry replaced. */
  overrides?: string;
  scope: "user" | "workspace";
  source: string;
  transport: string;
  /** Masked. */
  url?: string;
}

export interface CopilotAgent {
  name: string;
  scope: "user" | "repo";
  source: string;
}

export interface CopilotInventory {
  agents: CopilotAgent[];
  errors: ReadError[];
  hooks: CopilotHook[];
  /** Effective value: default true, the user setting, then a trusted repo's override. */
  includeCoAuthoredBy: boolean;
  instructions: CopilotInstruction[];
  mcp: CopilotMcpServer[];
  /** The Copilot home exists. */
  present: boolean;
  /** config.json lists a logged-in user (names are never copied). */
  signedIn: boolean;
  skills: CopilotSkill[];
  /** The repo root or a parent is in trustedFolders of <copilot home>/config.json. */
  trusted: boolean;
}

/** One Claude user item and whether Copilot gets it (the reconcile engine's state). */
export interface CopilotShareItem {
  kind: "skill" | "agent" | "rule" | "mcp";
  name: string;
  /** A repo item of the same name wins in this folder (a shared item stays "shared"). */
  repoWins: boolean;
  state: "shared" | "notShared" | "other" | "setup" | "repoWins";
  /** Why the item cannot be shared (text from the messages), for the states other, setup and repoWins. */
  why?: string;
}

/** What the UIs show about sharing with Copilot; only present when ~/.copilot exists. */
export interface CopilotShareState {
  items: CopilotShareItem[];
  signedIn: boolean;
  /** The repo root or a parent is in Copilot's trustedFolders. */
  trusted: boolean;
}

/** The `copilot` block of `agentry status --json`: the inventory without errors (those join the top-level list). */
export interface CopilotStatus extends Omit<CopilotInventory, "errors"> {
  home: string;
  /** Names of the Claude user items agentry shared with Copilot (state "shared"), per kind. */
  shared: {
    skills: string[];
    agents: string[];
    rules: string[];
    mcp: string[];
  };
}

// What OpenCode loads for a folder. Spec: cli/docs/opencode-support.md.
export interface OpenCodeSkill {
  name: string;
  /** Loaded through Claude compatibility (~/.claude/skills, .agents/skills), not an OpenCode folder. */
  native: boolean;
  scope: "user" | "repo";
  /** Lost to a same-named skill from a higher-precedence folder. */
  shadowed: boolean;
  /** The skill folder, or the .md file for a single-file skill. */
  source: string;
  state: "ok" | "broken";
  /** Where a symlink points. */
  target?: string;
}

export interface OpenCodeInstruction {
  file: string;
  scope: "user" | "repo";
  /** The config's `instructions` array, an AGENTS.md, or a CLAUDE.md fallback. */
  source: "config" | "agents" | "claude";
}

export interface OpenCodeAgent {
  name: string;
  scope: "user" | "repo";
  source: string;
}

export interface OpenCodeMcpServer {
  args?: string[];
  command?: string;
  disabled: boolean;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  name: string;
  scope: "user" | "repo";
  source: string;
  /** "local" or "remote" in the V2 shape; the entry's `type` otherwise. */
  transport: string;
  /** Masked. */
  url?: string;
}

export interface OpenCodeInventory {
  agents: OpenCodeAgent[];
  /** The user config file read, when one exists. */
  configFile?: string;
  errors: ReadError[];
  instructions: OpenCodeInstruction[];
  mcp: OpenCodeMcpServer[];
  /** The OpenCode config directory exists. */
  present: boolean;
  /** Which MCP shape the user config uses. */
  shape: "v1" | "v2" | "none";
  skills: OpenCodeSkill[];
}

/** One Claude user item and what OpenCode gets (the reconcile engine's state). */
export interface OpenCodeShareItem {
  kind: "skill" | "agent" | "rule" | "mcp";
  name: string;
  state: "native" | "shared" | "notShared" | "other";
  /** Why the item cannot be shared, for the states other and repoWins. */
  why?: string;
}

/** What the UIs show about sharing with OpenCode; only present when the OpenCode config directory exists. */
export interface OpenCodeState extends OpenCodeInventory {
  home: string;
  items: OpenCodeShareItem[];
}
