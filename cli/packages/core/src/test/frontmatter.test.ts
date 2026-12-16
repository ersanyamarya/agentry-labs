import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "vitest";
import { parseFrontmatter, readFrontmatter } from "../frontmatter.js";

describe("parseFrontmatter", () => {
  test("reads plain, quoted and list values and keeps key order", () => {
    const fields = parseFrontmatter(
      [
        "---",
        "name: trim",
        "description: Cut a video",
        "argument-hint: <path>",
        "allowed-tools: [Read, Bash]",
        "skills:",
        "  - alpha",
        "  - beta",
        "---",
        "body: not a field",
      ].join("\n")
    );
    assert.deepEqual(Object.keys(fields), [
      "name",
      "description",
      "argument-hint",
      "allowed-tools",
      "skills",
    ]);
    assert.deepEqual(fields, {
      name: "trim",
      description: "Cut a video",
      "argument-hint": "<path>",
      "allowed-tools": "Read, Bash",
      skills: "alpha, beta",
    });
  });

  test("reads folded and literal block scalars", () => {
    const fields = parseFrontmatter(
      [
        "---",
        "name: x",
        "description: >",
        "  First line",
        "  second line.",
        "",
        "  New paragraph.",
        "literal: |-",
        "  one",
        "  two",
        "last: yes",
        "---",
      ].join("\n")
    );
    assert.equal(fields.description, "First line second line.\nNew paragraph.");
    assert.equal(fields.literal, "one\ntwo");
    assert.equal(fields.last, "yes");
  });

  test("reads CRLF line endings and files without frontmatter", () => {
    assert.deepEqual(parseFrontmatter("---\r\nname: x\r\n---\r\n"), {
      name: "x",
    });
    assert.deepEqual(parseFrontmatter("# just text\n"), {});
  });
});

describe("readFrontmatter", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "agentry-frontmatter-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test("reads a file and returns an empty object when it is missing", () => {
    const file = join(dir, "SKILL.md");
    writeFileSync(
      file,
      '---\nname: trim\ndescription: "Cut: a video"\nuser-invocable: false\n---\n'
    );
    assert.deepEqual(readFrontmatter(file), {
      name: "trim",
      description: "Cut: a video",
      "user-invocable": "false",
    });
    assert.deepEqual(readFrontmatter(join(dir, "missing.md")), {});
  });
});
