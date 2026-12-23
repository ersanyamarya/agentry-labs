import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, test, vi } from "vitest";
import { createPaths } from "../paths.js";
import { createStatus } from "../status.js";

let dir: string;
let log: string;

// A `git` first on PATH that logs its arguments and runs the real one.
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "agentry-git-calls-")));
  log = join(dir, "calls.log");
  const real = execFileSync("sh", ["-c", "command -v git"], {
    encoding: "utf8",
  }).trim();
  const bin = join(dir, "bin");
  mkdirSync(bin);
  mkdirSync(join(dir, "repo", "sub"), { recursive: true });
  execFileSync("git", ["init", "-q"], { cwd: join(dir, "repo") });
  writeFileSync(log, "");
  writeFileSync(
    join(bin, "git"),
    `#!/bin/sh\necho "$*" >> "${log}"\nexec "${real}" "$@"\n`
  );
  chmodSync(join(bin, "git"), 0o755);
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const calls = () => readFileSync(log, "utf8").split("\n").filter(Boolean);

test("status asks git each question once", () => {
  const cwd = join(dir, "repo", "sub");
  const paths = createPaths({ cwd, env: { AGENTRY_HOME: join(dir, "home") } });
  const { project } = createStatus(paths).collect(cwd);
  assert.equal(project.root, join(dir, "repo"));
  assert.equal(project.repoKey, join(dir, "repo"));
  assert.ok(calls().length > 0);
  assert.deepEqual(calls(), [...new Set(calls())]);
});

test("a folder outside git is asked about once, and new paths ask again", () => {
  const cwd = join(dir, "plain");
  mkdirSync(cwd);
  const paths = createPaths({ cwd });
  assert.equal(paths.projectRoot(), cwd);
  assert.equal(paths.projectRoot(), cwd);
  assert.equal(calls().length, 1);
  execFileSync("git", ["init", "-q"], { cwd });
  const before = calls().length;
  createPaths({ cwd }).projectRoot();
  assert.equal(calls().length, before + 1);
});
