// Every coding agent program ("harness") agentry knows: where its settings are, which skill folders it reads, and what
// proves it is installed. A new harness should be one entry here and no code.
//
// Ids, names, settings folders and most skill folders come from https://github.com/vercel-labs/skills
// (src/agents/definitions.ts, read 2026-12-23), MIT License, Copyright (c) 2026 Vercel, Inc. Its project-only entries are
// left out. `node scripts/harness-drift.mjs` compares this table with it. Commands, apps, extensions and instruction files
// are agentry's own; an entry without any of the first three can be found, but never shown as installed.

/** How a harness reads user MCP servers. Sources: cli/docs/harness-config-sources.md. */
export interface HarnessMcp {
  file: string;
  /** json: an `mcpServers` object. toml: `[mcp_servers.<name>]` tables. */
  format: "json" | "toml";
  /** It connects to servers that use the old SSE transport. */
  sse: boolean;
  /** Its entries need `type: "stdio"`. */
  typed?: boolean;
  /** The field with a remote server's address. */
  url: "url" | "serverUrl";
  /** env: `${env:NAME}` in a value. fields: Codex's fields that name a variable. none: no documented way. */
  variables: "env" | "fields" | "none";
}

export interface Harness {
  /** The command's name is also used by unrelated tools, so it counts only when the settings folder exists. */
  ambiguousCommand?: boolean;
  /** macOS app names, without ".app". */
  apps?: string[];
  commands?: string[];
  /** It rewrites skills by itself while it works, so it can change the Claude skills it is given. */
  editsSkills?: boolean;
  /** The variable that moves the first settings folder. */
  envFolder?: string;
  /** Editor extension ids (VS Code and its forks). */
  extensions?: string[];
  /** Settings folders or files. "~" is the home folder, "$config" is XDG_CONFIG_HOME or ~/.config. */
  folders: string[];
  id: string;
  /** The file it reads its instructions for all projects from, checked against its docs. */
  instructions?: string;
  /** It keeps them in its own settings, so agentry cannot share them. */
  instructionsInSettings?: boolean;
  /** Its file for MCP servers; without one they are added by hand. */
  mcp?: HarnessMcp;
  name: string;
  /** A file next to `instructions` that it reads instead when that one has text. */
  overrideFile?: string;
  /** It loads ~/.claude/CLAUDE.md by itself, so a second copy would load twice. */
  readsClaudeInstructions?: boolean;
  /** It loads Claude's user skills from ~/.claude/skills by itself. */
  readsClaudeSkills?: boolean;
  /** The user-level skill folders it reads. */
  skills: string[];
}

export const HARNESSES: Harness[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    folders: ["~/.claude"],
    skills: [],
    envFolder: "CLAUDE_CONFIG_DIR",
    commands: ["claude"],
    apps: ["Claude"],
    extensions: ["anthropic.claude-code"],
    instructions: "~/.claude/CLAUDE.md",
  },
  {
    id: "github-copilot",
    name: "GitHub Copilot",
    folders: ["~/.copilot"],
    skills: ["~/.copilot/skills", "~/.agents/skills"],
    envFolder: "COPILOT_HOME",
    commands: ["copilot"],
    extensions: ["github.copilot", "github.copilot-chat"],
    instructions: "~/.copilot/copilot-instructions.md",
  },
  {
    id: "opencode",
    name: "OpenCode",
    folders: ["$config/opencode"],
    skills: ["$config/opencode/skills", "~/.agents/skills"],
    commands: ["opencode"],
    apps: ["OpenCode"],
    instructions: "$config/opencode/AGENTS.md",
    readsClaudeSkills: true,
  },
  {
    id: "codex",
    name: "Codex",
    folders: ["~/.codex"],
    skills: ["~/.agents/skills", "~/.codex/skills"],
    envFolder: "CODEX_HOME",
    commands: ["codex"],
    apps: ["Codex"],
    extensions: ["openai.chatgpt"],
    instructions: "~/.codex/AGENTS.md",
    overrideFile: "AGENTS.override.md",
    mcp: {
      file: "~/.codex/config.toml",
      format: "toml",
      url: "url",
      variables: "fields",
      sse: false,
    },
  },
  {
    id: "antigravity",
    name: "Antigravity",
    folders: [
      "~/.gemini/config",
      "~/.gemini/antigravity",
      "~/.gemini/antigravity-ide",
      "~/.gemini/antigravity-cli",
    ],
    skills: ["~/.gemini/config/skills", "~/.agents/skills"],
    commands: ["agy"],
    apps: ["Antigravity", "Antigravity IDE"],
    instructions: "~/.gemini/AGENTS.md",
    mcp: {
      file: "~/.gemini/config/mcp_config.json",
      format: "json",
      url: "serverUrl",
      variables: "none",
      sse: false,
    },
  },
  {
    id: "cursor",
    name: "Cursor",
    instructionsInSettings: true,
    mcp: {
      file: "~/.cursor/mcp.json",
      format: "json",
      url: "url",
      variables: "env",
      sse: true,
      typed: true,
    },
    folders: ["~/.cursor"],
    skills: ["~/.agents/skills", "~/.cursor/skills"],
    commands: ["cursor", "cursor-agent"],
    apps: ["Cursor"],
    readsClaudeSkills: true,
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    // Not its GEMINI.md: Antigravity reads that file too, and would load everything twice.
    folders: ["~/.gemini/settings.json"],
    skills: ["~/.agents/skills", "~/.gemini/skills"],
    commands: ["gemini"],
  },
  {
    id: "adal",
    name: "AdaL",
    folders: ["~/.adal"],
    skills: ["~/.adal/skills"],
  },
  {
    id: "aider-desk",
    name: "AiderDesk",
    folders: ["~/.aider-desk"],
    skills: ["~/.aider-desk/skills"],
    apps: ["AiderDesk"],
  },
  {
    id: "amp",
    name: "Amp",
    folders: ["$config/amp"],
    skills: ["~/.agents/skills"],
    commands: ["amp"],
    instructions: "$config/amp/AGENTS.md",
    readsClaudeSkills: true,
  },
  {
    id: "astrbot",
    name: "AstrBot",
    folders: ["~/.astrbot"],
    skills: ["~/.astrbot/data/skills"],
  },
  {
    id: "augment",
    name: "Augment",
    folders: ["~/.augment"],
    skills: ["~/.agents/skills"],
    commands: ["auggie"],
    extensions: ["augment.vscode-augment"],
    readsClaudeSkills: true,
    // One of the files in its rules folder.
    instructions: "~/.augment/rules/agentry.md",
  },
  {
    id: "autohand-code",
    name: "Autohand Code CLI",
    folders: ["~/.autohand"],
    skills: ["~/.agents/skills"],
    envFolder: "AUTOHAND_HOME",
  },
  {
    id: "cline",
    name: "Cline",
    // One of the files in its rules folder.
    instructions: "~/.cline/rules/agentry.md",
    folders: ["~/.cline"],
    skills: ["~/.agents/skills"],
    commands: ["cline"],
    extensions: ["saoudrizwan.claude-dev"],
  },
  {
    id: "codestudio",
    name: "Code Studio",
    folders: ["~/.codestudio"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "codearts-agent",
    name: "CodeArts Agent",
    folders: ["~/.codeartsdoer"],
    skills: ["~/.codeartsdoer/skills"],
  },
  {
    id: "codebuddy",
    name: "CodeBuddy",
    folders: ["~/.codebuddy"],
    skills: ["~/.codebuddy/skills"],
    commands: ["codebuddy"],
    apps: ["CodeBuddy"],
    instructions: "~/.codebuddy/CODEBUDDY.md",
  },
  {
    id: "codemaker",
    name: "Codemaker",
    folders: ["~/.codemaker"],
    skills: ["~/.codemaker/skills"],
  },
  {
    id: "command-code",
    name: "Command Code",
    folders: ["~/.commandcode"],
    skills: ["~/.agents/skills"],
    instructions: "~/.commandcode/AGENTS.md",
  },
  {
    id: "continue",
    name: "Continue",
    folders: ["~/.continue"],
    skills: ["~/.continue/skills"],
    extensions: ["continue.continue"],
  },
  {
    id: "cortex",
    name: "Cortex Code",
    folders: ["~/.snowflake/cortex"],
    skills: ["~/.snowflake/cortex/skills"],
  },
  {
    id: "crush",
    name: "Crush",
    folders: ["$config/crush"],
    skills: ["~/.agents/skills"],
    commands: ["crush"],
    readsClaudeSkills: true,
    instructions: "$config/crush/CRUSH.md",
  },
  {
    id: "deepagents",
    name: "Deep Agents",
    folders: ["~/.deepagents"],
    skills: ["~/.agents/skills"],
    commands: ["deepagents"],
  },
  {
    id: "devin",
    name: "Devin for Terminal",
    folders: ["$config/devin"],
    skills: ["~/.agents/skills"],
    commands: ["devin"],
    readsClaudeSkills: true,
    readsClaudeInstructions: true,
  },
  {
    id: "dexto",
    name: "Dexto",
    folders: ["~/.dexto"],
    skills: ["~/.agents/skills"],
    commands: ["dexto"],
  },
  {
    id: "droid",
    name: "Droid",
    folders: ["~/.factory"],
    skills: ["~/.agents/skills"],
    commands: ["droid"],
    instructions: "~/.factory/AGENTS.md",
  },
  {
    id: "firebender",
    name: "Firebender",
    folders: ["~/.firebender"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "forgecode",
    name: "ForgeCode",
    folders: ["~/.forge"],
    skills: ["~/.agents/skills"],
    commands: ["forge"],
    ambiguousCommand: true,
    envFolder: "FORGE_CONFIG",
    instructions: "~/.forge/AGENTS.md",
  },
  {
    id: "fx",
    name: "fx",
    folders: ["~/.fx"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "goose",
    name: "Goose",
    folders: ["$config/goose"],
    skills: ["~/.agents/skills"],
    commands: ["goose"],
    ambiguousCommand: true,
    apps: ["Goose"],
    instructions: "$config/goose/.goosehints",
  },
  {
    id: "grok",
    name: "Grok Build",
    folders: ["~/.grok"],
    skills: ["~/.agents/skills"],
    envFolder: "GROK_HOME",
    commands: ["grok"],
    instructions: "~/.grok/AGENTS.md",
  },
  {
    id: "hermes-agent",
    name: "Hermes Agent",
    folders: ["~/.hermes"],
    skills: ["~/.hermes/skills"],
    envFolder: "HERMES_HOME",
    commands: ["hermes"],
    ambiguousCommand: true,
    editsSkills: true,
  },
  {
    id: "bob",
    name: "IBM Bob",
    folders: ["~/.bob"],
    skills: ["~/.bob/skills"],
  },
  {
    id: "inference-sh",
    name: "inference.sh",
    folders: ["~/.inferencesh"],
    skills: ["~/.inferencesh/skills"],
  },
  {
    id: "jazz",
    name: "Jazz",
    folders: ["~/.jazz"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "junie",
    name: "Junie",
    folders: ["~/.junie"],
    skills: ["~/.agents/skills"],
    commands: ["junie"],
    instructions: "~/.junie/AGENTS.md",
  },
  {
    id: "kilo",
    name: "Kilo Code",
    folders: ["~/.kilo", "~/.kilocode"],
    skills: ["~/.agents/skills"],
    commands: ["kilo"],
    extensions: ["kilocode.kilo-code"],
  },
  {
    id: "kimchi",
    name: "Kimchi",
    folders: ["~/.config/kimchi"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "kimi-code-cli",
    name: "Kimi Code CLI",
    folders: ["~/.kimi-code", "~/.kimi"],
    skills: ["~/.agents/skills"],
    commands: ["kimi"],
    envFolder: "KIMI_CODE_HOME",
    instructions: "~/.kimi-code/AGENTS.md",
  },
  {
    id: "kiro-cli",
    name: "Kiro CLI",
    folders: ["~/.kiro"],
    skills: ["~/.agents/skills"],
    commands: ["kiro-cli", "kiro"],
    apps: ["Kiro"],
    instructions: "~/.kiro/steering/AGENTS.md",
  },
  {
    id: "kode",
    name: "Kode",
    folders: ["~/.kode"],
    skills: ["~/.kode/skills"],
    commands: ["kode"],
  },
  {
    id: "lingma",
    name: "Lingma",
    folders: ["~/.lingma"],
    skills: ["~/.lingma/skills"],
  },
  {
    id: "loaf",
    name: "Loaf",
    folders: ["~/.loaf"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "mcpjam",
    name: "MCPJam",
    folders: ["~/.mcpjam"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "minimax-code",
    name: "MiniMax Code",
    folders: ["~/.minimax"],
    skills: ["~/.agents/skills"],
    apps: ["MiniMax Code"],
  },
  {
    id: "mistral-vibe",
    name: "Mistral Vibe",
    folders: ["~/.vibe"],
    skills: ["~/.agents/skills"],
    envFolder: "VIBE_HOME",
    commands: ["vibe"],
    ambiguousCommand: true,
    instructions: "~/.vibe/AGENTS.md",
  },
  {
    id: "moxby",
    name: "Moxby",
    folders: ["~/.moxby"],
    skills: ["~/.moxby/skills"],
  },
  {
    id: "mux",
    name: "Mux",
    folders: ["~/.mux"],
    skills: ["~/.agents/skills"],
    apps: ["Mux"],
  },
  {
    id: "neovate",
    name: "Neovate",
    folders: ["~/.neovate"],
    skills: ["~/.neovate/skills"],
  },
  {
    id: "ona",
    name: "Ona",
    folders: ["~/.ona"],
    skills: ["~/.ona/skills"],
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    folders: ["~/.openclaw"],
    skills: ["~/.openclaw/skills"],
    commands: ["openclaw"],
  },
  {
    id: "openhands",
    name: "OpenHands",
    folders: ["~/.openhands"],
    skills: ["~/.agents/skills"],
    commands: ["openhands"],
  },
  {
    id: "pi",
    name: "Pi",
    folders: ["~/.pi/agent"],
    skills: ["~/.agents/skills"],
    commands: ["pi"],
    ambiguousCommand: true,
    instructions: "~/.pi/agent/AGENTS.md",
    overrideFile: "AGENTS.override.md",
  },
  {
    id: "pochi",
    name: "Pochi",
    folders: ["~/.pochi"],
    skills: ["~/.agents/skills"],
    commands: ["pochi"],
  },
  {
    id: "posit-assistant",
    name: "Posit Assistant",
    folders: ["~/.posit/assistant", "~/.positai"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "qoder",
    name: "Qoder",
    folders: ["~/.qoder"],
    skills: ["~/.agents/skills"],
    commands: ["qodercli"],
    apps: ["Qoder"],
    instructions: "~/.qoder/AGENTS.md",
  },
  {
    id: "qoder-cn",
    name: "Qoder CN",
    folders: ["~/.qoder-cn"],
    skills: ["~/.agents/skills"],
  },
  {
    id: "qwen-code",
    name: "Qwen Code",
    folders: ["~/.qwen"],
    skills: ["~/.agents/skills"],
    envFolder: "QWEN_HOME",
    commands: ["qwen"],
    instructions: "~/.qwen/QWEN.md",
  },
  {
    id: "reasonix",
    name: "Reasonix",
    folders: ["~/.reasonix"],
    skills: ["~/.agents/skills"],
    envFolder: "REASONIX_HOME",
  },
  {
    id: "roo",
    name: "Roo Code",
    folders: ["~/.roo"],
    skills: ["~/.agents/skills"],
    extensions: ["rooveterinaryinc.roo-cline"],
    // One of the files in its rules folder.
    instructions: "~/.roo/rules/agentry.md",
  },
  {
    id: "rovodev",
    name: "Rovo Dev",
    folders: ["~/.rovo", "~/.rovodev"],
    skills: ["~/.agents/skills"],
    instructions: "~/.rovodev/AGENTS.md",
  },
  {
    id: "sarvam-code",
    name: "Sarvam Code",
    folders: ["~/.sarvam"],
    skills: ["~/.agents/skills"],
    envFolder: "SARVAM_HOME",
  },
  {
    id: "tabnine-cli",
    name: "Tabnine CLI",
    folders: ["~/.tabnine"],
    skills: ["~/.agents/skills"],
    commands: ["tabnine"],
  },
  {
    id: "terramind",
    name: "Terramind",
    folders: ["~/.terramind"],
    skills: ["~/.terramind/skills"],
  },
  {
    id: "tinycloud",
    name: "Tinycloud",
    folders: ["~/.tinycloud"],
    skills: ["~/.tinycloud/skills"],
  },
  {
    id: "trae",
    name: "Trae",
    folders: ["~/.trae"],
    skills: ["~/.trae/skills"],
    apps: ["Trae"],
  },
  {
    id: "trae-cn",
    name: "Trae CN",
    folders: ["~/.trae-cn"],
    skills: ["~/.trae-cn/skills"],
    apps: ["Trae CN"],
  },
  {
    id: "warp",
    name: "Warp",
    folders: ["~/.warp"],
    skills: ["~/.agents/skills"],
    apps: ["Warp"],
  },
  {
    id: "windsurf",
    name: "Windsurf",
    folders: ["~/.codeium/windsurf"],
    skills: ["~/.agents/skills"],
    commands: ["windsurf"],
    apps: ["Windsurf"],
  },
  {
    id: "zcode",
    name: "ZCode",
    folders: ["~/.zcode"],
    skills: ["~/.agents/skills"],
    apps: ["ZCode"],
  },
  {
    id: "zed",
    name: "Zed",
    folders: ["$config/zed"],
    skills: ["~/.agents/skills"],
    commands: ["zed"],
    apps: ["Zed"],
    instructions: "$config/zed/AGENTS.md",
  },
  {
    id: "zencoder",
    name: "Zencoder",
    folders: ["~/.zencoder"],
    skills: ["~/.agents/skills"],
    extensions: ["zencoderai.zencoder"],
  },
  {
    id: "zenflow",
    name: "Zenflow",
    folders: ["~/.zencoder"],
    skills: ["~/.agents/skills"],
  },
];
