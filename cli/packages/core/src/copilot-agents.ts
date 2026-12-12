// Turns a Claude agent file into a Copilot agent file.
// Copilot agents live in ~/.copilot/agents/<name>.md and use a similar markdown format with frontmatter.
// The fields Copilot supports are based on the GitHub Copilot CLI custom agents configuration.

import { frontmatter } from "./agents.js";
import { messages } from "./messages.js";

export type CopilotAgent =
  | { text: string; warnings: string[] }
  | { error: string };

const t = messages().copilot;

// Copilot supported fields based on GitHub Copilot custom agents docs
const HANDLED = new Set([
  "name",
  "description",
  "model",
  "tools",
  "disallowedTools",
  "maxTurns",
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

export const translateCopilotAgent = (
  name: string,
  text: string
): CopilotAgent => {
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
  const lines = ["---", `description: ${description}`, `name: ${name}`];

  const model = fields.model?.trim();
  if (model && model !== "inherit") {
    // Copilot model IDs are provider-dependent (e.g., "anthropic/claude-opus-4")
    // We pass through full model IDs as-is with a warning if it's an alias
    const ALIASES = new Set(["sonnet", "opus", "haiku", "fable"]);
    if (ALIASES.has(model.toLowerCase())) {
      return { error: t.modelAlias(model) };
    }
    // Full Claude model IDs like "claude-opus-4" work as "anthropic/claude-opus-4"
    // Other IDs are passed through
    const copilotModel = model.startsWith("claude-")
      ? `anthropic/${model}`
      : model;
    warnings.push(t.modelProvider(copilotModel));
    lines.push(`model: ${copilotModel}`);
  }

  const maxTurns = fields.maxTurns?.trim();
  if (maxTurns !== undefined) {
    if (!/^[1-9]\d*$/.test(maxTurns)) {
      return { error: t.badMaxTurns(maxTurns) };
    }
    lines.push(`maxTurns: ${maxTurns}`);
  }

  // Tools handling: Copilot may not support the same tool model as Claude
  // For now, we pass through tools and disallowedTools as-is with warnings
  const tools = fields.tools === undefined ? [] : splitTools(fields.tools);
  const disallowedTools =
    fields.disallowedTools === undefined
      ? []
      : splitTools(fields.disallowedTools);

  if (tools.length > 0) {
    lines.push(`tools: ${tools.join(", ")}`);
    warnings.push(t.toolsAllowlist);
  }
  if (disallowedTools.length > 0) {
    lines.push(`disallowedTools: ${disallowedTools.join(", ")}`);
  }

  // Warn about unhandled fields
  for (const key of Object.keys(fields)) {
    if (HANDLED.has(key)) {
      continue;
    }
    warnings.push(key === "color" ? t.droppedColor : t.droppedField(key));
  }

  return { text: `${lines.join("\n")}\n---${body}`, warnings };
};
