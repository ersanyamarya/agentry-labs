import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, test } from "vitest";
import { createFixture, type Fixture } from "./helpers/fixture.js";

let fx: Fixture;
afterEach(() => fx?.cleanup());

test("agentry harness: a readable list, --json, and usage errors", () => {
  fx = createFixture();
  mkdirSync(join(fx.home, ".bob"), { recursive: true });
  const text = fx.run(["harness"]);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /Settings found, but no app or command/);
  assert.match(text.stdout, /IBM Bob\s+off: skills 0 of \d+, instructions not/);
  const json = JSON.parse(fx.run(["harness", "list", "--json"]).stdout);
  const bob = json.find((item: { id: string }) => item.id === "bob");
  assert.deepEqual(bob.evidence, ["~/.bob"]);
  assert.equal(bob.state, "settings");
  assert.equal(fx.run(["harness", "nope"]).status, 2);
  assert.equal(fx.run(["harness", "on"]).status, 2);
  assert.equal(fx.run(["harness", "on", "bob", "--all"]).status, 2);
  assert.equal(fx.run(["harness", "on", "bob", "--yes"]).status, 0);
  assert.match(fx.run(["harness"]).stdout, /IBM Bob\s+on: skills/);
  assert.equal(fx.run(["sync", "--keep", "a", "--replace", "b"]).status, 2);
  assert.equal(fx.run(["sync", "--keep", "mcp/nope"]).status, 1);
  assert.match(fx.run(["--help"]).stdout, /harness \[list\] \[--json\]/);
});
