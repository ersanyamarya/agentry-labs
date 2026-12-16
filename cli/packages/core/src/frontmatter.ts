// Parses the YAML frontmatter of a markdown file (SKILL.md, agent .md) into its top-level fields.
// Handles plain and quoted values, `[a, b]` inline and multi-line (`- item`) lists, indented continuation
// lines, and folded (`>`) or literal (`|`) block scalars. Nested maps are flattened into their parent's value.
// Anything the file does not say is left out.

import { existsSync, readFileSync } from "node:fs";

const unquote = (value: string): string =>
  value.replace(/^(["'])(.*)\1$/, "$2").trim();

const blockValue = (style: "|" | ">", raw: string[]): string => {
  const content = raw.map((line) => line.replace(/\t/g, "  "));
  const indents = content
    .filter((line) => line.trim() !== "")
    .map((line) => line.match(/^\s*/)?.[0].length ?? 0);
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  const lines = content.map((line) =>
    line.trim() === "" ? "" : line.slice(Math.min(indent, line.length))
  );
  if (style === "|") {
    return lines.join("\n").trimEnd();
  }
  let folded = "";
  for (const line of lines) {
    if (line === "") {
      folded += "\n";
    } else {
      if (folded && !folded.endsWith("\n")) {
        folded += " ";
      }
      folded += line;
    }
  }
  return folded.trimEnd();
};

export const parseFrontmatter = (text: string): Record<string, string> => {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) {
    return {};
  }
  const fields: Record<string, string> = {};
  const lines = (match[1] as string).split(/\r?\n/);
  let key = "";
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] as string;
    const pair = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (pair) {
      key = pair[1] as string;
      const raw = (pair[2] as string).trim();
      if (/^[>|][+-]?\d*$/.test(raw)) {
        const block: string[] = [];
        while (index + 1 < lines.length) {
          const next = lines[index + 1] as string;
          if (next.trim() !== "" && !/^\s/.test(next)) {
            break;
          }
          block.push(next);
          index += 1;
        }
        fields[key] = blockValue(raw.startsWith(">") ? ">" : "|", block);
      } else {
        fields[key] = unquote(raw.replace(/^\[(.*)\]$/, "$1"));
      }
    } else if (key && /^\s+-\s+/.test(line)) {
      const item = unquote(line.replace(/^\s+-\s+/, ""));
      fields[key] = fields[key] ? `${fields[key]}, ${item}` : item;
    } else if (key && /^\s+\S/.test(line)) {
      const continuation = line.trim();
      fields[key] = fields[key]
        ? `${fields[key]} ${continuation}`
        : continuation;
    }
  }
  return fields;
};

export const readFrontmatter = (file: string): Record<string, string> => {
  if (!existsSync(file)) {
    return {};
  }
  return parseFrontmatter(readFileSync(file, "utf8"));
};
