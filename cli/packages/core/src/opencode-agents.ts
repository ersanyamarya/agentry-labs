// Turns a Claude agent file into an OpenCode one (the V2 format; see cli/docs/opencode-support.md, "Agents"). Pure: it
// reads text and returns text. The frontmatter is rewritten (mode: subagent, mapped model, deny-only permissions,
// steps); the body is copied byte for byte. A field with no OpenCode equivalent is a warning, one per field; anything
// that would widen access or guess a model is a why-not.

import { frontmatter } from "./agents.js";
import { messages } from "./messages.js";

export type OpenCodeAgent =
  | { text: string; warnings: string[] }
  | { error: string };

interface Rule {
  action: string;
  effect: "deny";
  resource: string;
}

const t = messages().opencode.agents;

const ALIASES = new Set(["sonnet", "opus", "haiku", "fable"]);
const MANAGED = [
  "read",
  "edit",
  "glob",
  "grep",
  "shell",
  "webfetch",
  "websearch",
  "subagent",
  "skill",
];
const ACTIONS: Record<string, string> = {
  Read: "read",
  Write: "edit",
  Edit: "edit",
  MultiEdit: "edit",
  NotebookEdit: "edit",
  Bash: "shell",
  PowerShell: "shell",
  Grep: "grep",
  Glob: "glob",
  WebFetch: "webfetch",
  WebSearch: "websearch",
  Agent: "subagent",
  Task: "subagent",
  Skill: "skill",
};
// Fields handled below or that need no warning (OpenCode subagents always run in the background).
const HANDLED = new Set([
  "name",
  "description",
  "model",
  "tools",
  "disallowedTools",
  "maxTurns",
  "background",
]);

// Split on commas that are not inside parentheses: `Read, Agent(a, b)`.
const splitTools = (value: string): string[] => {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
    }
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
};

const mcpAction = (entry: string): string | undefined => {
  const match = entry.match(/^mcp__([^_].*?)(?:__(.+))?$/);
  if (!match) {
    return;
  }
  const clean = (part: string) => part.replace(/[^A-Za-z0-9_*-]/g, "_");
  return `${clean(match[1] as string)}_${clean(match[2] ?? "*")}`;
};

// YAML double-quoted strings are a superset of JSON strings, so JSON.stringify quotes any value safely.
const quote = (value: string): string => JSON.stringify(value);

export const translateOpenCodeAgent = (
  name: string,
  text: string
): OpenCodeAgent => {
  if (!name.trim() || /[/\\]/.test(name)) {
    return { error: t.badName(name) };
  }
  const fields = frontmatter(text);
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const body = match ? text.slice(match[0].length) : text;
  const warnings: string[] = [];

  const description = fields.description?.trim();
  if (!description) {
    return { error: t.noDescription };
  }
  if (/^[>|][+-]?\d*$/.test(description)) {
    return { error: t.blockDescription };
  }
  const lines = ["---", `description: ${quote(description)}`, "mode: subagent"];

  const model = fields.model?.trim();
  if (model && model !== "inherit") {
    if (ALIASES.has(model.toLowerCase())) {
      return { error: t.modelAlias(model) };
    }
    if (!/^claude-[a-z0-9][a-z0-9.-]*$/i.test(model)) {
      return { error: t.modelUnknown(model) };
    }
    const id = `anthropic/${model}`;
    warnings.push(t.modelProvider(id));
    lines.push(`model: ${quote(id)}`);
  }

  const maxTurns = fields.maxTurns?.trim();
  if (maxTurns !== undefined) {
    if (!/^[1-9]\d*$/.test(maxTurns)) {
      return { error: t.badMaxTurns(maxTurns) };
    }
    lines.push(`steps: ${maxTurns}`);
  }

  const denied = new Set<string>();
  const specifier = (entry: string) =>
    /^[^(]+\(.*\)$/.test(entry) && !/^(Agent|Task)\(/.test(entry);
  const base = (entry: string) => entry.replace(/\(.*\)$/, "");
  const listed = fields.tools === undefined ? [] : splitTools(fields.tools);
  const disallowed =
    fields.disallowedTools === undefined
      ? []
      : splitTools(fields.disallowedTools);

  for (const entry of [...listed, ...disallowed]) {
    if (specifier(entry)) {
      return { error: t.toolSpecifier(entry) };
    }
  }
  for (const entry of disallowed) {
    const action = ACTIONS[base(entry)] ?? mcpAction(entry);
    if (!action) {
      return { error: t.disallowedUnmapped(entry) };
    }
    denied.add(action);
  }
  if (fields.tools !== undefined) {
    const allowed = new Set<string>();
    const edits = new Set<string>();
    for (const entry of listed) {
      const tool = base(entry);
      const action = ACTIONS[tool];
      if (action) {
        allowed.add(action);
        if (action === "edit") {
          edits.add(tool);
        }
        if (entry !== tool) {
          warnings.push(t.toolSubagentList(entry));
        }
      } else if (entry.startsWith("mcp__")) {
        warnings.push(t.toolMcp(entry));
      } else if (tool === "AskUserQuestion") {
        warnings.push(t.toolQuestion);
      } else {
        warnings.push(t.toolUnmapped(entry));
      }
    }
    if (edits.size > 0 && !(edits.has("Edit") && edits.has("Write"))) {
      warnings.push(t.toolEdit);
    }
    for (const action of MANAGED) {
      if (!allowed.has(action)) {
        denied.add(action);
      }
    }
    warnings.push(t.toolsAllowlist);
  }
  // Managed actions first, in their fixed order, then the rest (MCP actions) in the order they were found.
  const rules: Rule[] = [
    ...MANAGED.filter((action) => denied.has(action)),
    ...[...denied].filter((action) => !MANAGED.includes(action)),
  ].map((action) => ({ action, resource: "*", effect: "deny" }));
  if (rules.length > 0) {
    lines.push("permissions:");
    for (const rule of rules) {
      lines.push(
        `  - action: ${quote(rule.action)}`,
        `    resource: ${quote(rule.resource)}`,
        `    effect: ${rule.effect}`
      );
    }
  }

  for (const key of Object.keys(fields)) {
    if (HANDLED.has(key)) {
      continue;
    }
    warnings.push(key === "color" ? t.droppedColor : t.droppedField(key));
  }

  return { text: `${lines.join("\n")}\n---${body}`, warnings };
};
