import assert from "node:assert/strict";
import { afterEach, test } from "vitest";
import { createFixture, type Fixture } from "./helpers/fixture.js";

let fx: Fixture;
afterEach(() => fx?.cleanup());

test("agentry usage: text, --json, --days and usage errors", () => {
  fx = createFixture();
  const text = fx.run(["usage"]);
  assert.equal(text.status, 0);
  assert.match(text.stdout, /No Claude Code logs from the last 30 days/);
  const json = JSON.parse(fx.run(["usage", "--days", "7", "--json"]).stdout);
  assert.equal(json.period.days, 7);
  assert.deepEqual(json.agents.measured, ["Claude Code"]);
  for (const args of [
    ["x"],
    ["--days", "0"],
    ["--days", "1.5"],
    ["--days", "a"],
  ]) {
    assert.equal(fx.run(["usage", ...args]).status, 2, args.join(" "));
  }
  assert.match(fx.run(["--help"]).stdout, /usage \[--days N\] \[--json\]/);
});
