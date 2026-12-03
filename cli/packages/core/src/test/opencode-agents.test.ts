import { describe, expect, it } from "vitest";
import { translateOpenCodeAgent } from "../opencode-agents.js";

const file = (front: string, body = "\nYou review code.\n") =>
  `---\nname: reviewer\ndescription: Reviews code\n${front}---${body}`;

const ok = (name: string, text: string) => {
  const result = translateOpenCodeAgent(name, text);
  if ("error" in result) {
    throw new Error(result.error);
  }
  return result;
};
const bad = (name: string, text: string) => {
  const result = translateOpenCodeAgent(name, text);
  if (!("error" in result)) {
    throw new Error("expected a why-not");
  }
  return result.error;
};

describe("translateOpenCodeAgent", () => {
  it("writes mode subagent and keeps the body byte for byte", () => {
    const body = "\n\n  Body  with\ttabs \n\n---\nnot frontmatter\n";
    const result = ok("reviewer", file("", body));
    expect(result.text).toBe(
      `---\ndescription: "Reviews code"\nmode: subagent\n---${body}`
    );
    expect(result.warnings).toEqual([]);
  });

  it("refuses text without frontmatter or description", () => {
    expect(bad("reviewer", "Just a body\n")).toMatch(/description/);
    expect(bad("reviewer", "---\nname: x\n---\nbody")).toMatch(/description/);
    expect(bad("reviewer", "---\ndescription: >\n  long\n---\nb")).toMatch(
      /multi-line/
    );
  });

  it("refuses a bad name", () => {
    for (const name of ["", "a/b", "a\\b"]) {
      expect(bad(name, file(""))).toMatch(/not usable/);
    }
  });

  it("keeps CRLF in the body and reads CRLF frontmatter", () => {
    const text =
      "---\r\ndescription: D\r\nmodel: inherit\r\n---\r\nbody\r\nmore\r\n";
    const result = ok("a", text);
    expect(result.text).toBe(
      `---\ndescription: "D"\nmode: subagent\n---\r\nbody\r\nmore\r\n`
    );
  });

  it.each([
    ["absent", "", undefined],
    ["inherit", "model: inherit\n", undefined],
    ["full id", "model: claude-opus-5-5\n", "anthropic/claude-opus-5-5"],
  ])("model %s", (_label, front, written) => {
    const result = ok("a", file(front));
    if (written) {
      expect(result.text).toContain(`model: "${written}"`);
      expect(result.warnings.join()).toContain(written);
    } else {
      expect(result.text).not.toContain("model:");
      expect(result.warnings).toEqual([]);
    }
  });

  it.each(["sonnet", "opus", "haiku", "fable"])(
    "alias %s is a why-not",
    (m) => {
      expect(bad("a", file(`model: ${m}\n`))).toContain(m);
    }
  );

  it.each([
    "anthropic/claude-opus-5-5",
    "claude-opus-5-5#high",
    "arn:aws:bedrock:x",
    "gpt-5",
  ])("model %s is a why-not", (m) => {
    expect(bad("a", file(`model: ${m}\n`))).toContain("cannot be mapped");
  });

  it("maps maxTurns to steps and refuses a bad value", () => {
    expect(ok("a", file("maxTurns: 12\n")).text).toContain("steps: 12\n");
    expect(bad("a", file("maxTurns: 0\n"))).toMatch(/positive integer/);
    expect(bad("a", file("maxTurns: many\n"))).toMatch(/positive integer/);
  });

  it("turns a tools allowlist into deny rules only", () => {
    const result = ok("a", file("tools: Read, Grep, Glob, Edit, Write\n"));
    expect(result.text).toContain("permissions:");
    for (const action of [
      "shell",
      "webfetch",
      "websearch",
      "subagent",
      "skill",
    ]) {
      expect(result.text).toContain(`action: "${action}"`);
    }
    for (const action of ["read", "grep", "glob", "edit"]) {
      expect(result.text).not.toContain(`action: "${action}"`);
    }
    expect(result.text).not.toContain("allow");
    expect(result.text).not.toMatch(/action: "\*"/);
    expect(result.warnings.some((w) => /allowlist/.test(w))).toBe(true);
  });

  it("reads a multi-line tools list and warns on unknown and partial tools", () => {
    const result = ok(
      "a",
      file(
        "tools:\n  - Read\n  - Write\n  - TodoWrite\n  - mcp__git__status\n  - Agent(a, b)\n"
      )
    );
    expect(result.warnings.some((w) => w.includes("TodoWrite"))).toBe(true);
    expect(result.warnings.some((w) => w.includes("mcp__git__status"))).toBe(
      true
    );
    expect(result.warnings.some((w) => /edit action/.test(w))).toBe(true);
    expect(result.warnings.some((w) => w.includes("Agent(a, b)"))).toBe(true);
    expect(result.text).not.toContain('action: "subagent"');
    expect(result.text).toContain('action: "shell"');
  });

  it("turns disallowedTools into deny rules, and wins over tools", () => {
    const result = ok(
      "a",
      file("tools: Read, Bash\ndisallowedTools: Bash, mcp__git__push\n")
    );
    expect(result.text).toContain('action: "shell"');
    expect(result.text).toContain('action: "git_push"');
    expect(ok("a", file("disallowedTools: Write\n")).text).toContain(
      'action: "edit"'
    );
    expect(ok("a", file("disallowedTools: Write\n")).warnings).toEqual([]);
  });

  it("refuses a disallowed tool it cannot map or a specifier", () => {
    expect(bad("a", file("disallowedTools: TodoWrite\n"))).toContain(
      "TodoWrite"
    );
    expect(bad("a", file("tools: Bash(git *)\n"))).toContain("Bash(git *)");
    expect(bad("a", file("disallowedTools: Bash(rm *)\n"))).toContain(
      "Bash(rm *)"
    );
  });

  it("warns once for each field with no equivalent and never writes V1 keys", () => {
    const result = ok(
      "a",
      file(
        "color: red\npermissionMode: plan\nhooks:\n  a: b\nskills: x\nbackground: true\nweird: 1\n"
      )
    );
    expect(result.warnings).toHaveLength(5);
    for (const key of ["permissionMode", "hooks", "skills", "weird"]) {
      expect(result.warnings.filter((w) => w.includes(key))).toHaveLength(1);
    }
    expect(result.warnings.filter((w) => w.includes("color"))).toHaveLength(1);
    expect(result.text).not.toMatch(
      /^(tools|permission|temperature|maxSteps):/m
    );
  });

  it("quotes a description safely", () => {
    const result = ok("a", "---\ndescription: 'Use: for \"x\" # y'\n---\nb");
    expect(result.text).toContain('description: "Use: for \\"x\\" # y"');
  });
});
