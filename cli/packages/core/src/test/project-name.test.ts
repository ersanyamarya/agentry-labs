import assert from "node:assert/strict";
import { test } from "vitest";
import { projectName, withProject } from "../messages.js";

test("a project is named after its folder; a root folder keeps the words", () => {
  assert.equal(projectName("/work/acme-api"), "acme-api");
  assert.equal(projectName("/work/acme-api/"), "acme-api");
  assert.equal(projectName("C:\\work\\acme-api"), "acme-api");
  assert.equal(projectName("/"), "this project");
});

test("the name takes the place of the words, whatever characters it has", () => {
  assert.equal(
    withProject("Loaded in this project", "acme-api"),
    "Loaded in acme-api"
  );
  assert.equal(withProject("This project", "$& a.b"), "$& a.b");
});
