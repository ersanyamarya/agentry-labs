import assert from "node:assert/strict";
import { test } from "node:test";
import { addToArray, deleteObjectPath, parseJsonc, removeFromArray, setObjectPath } from "../lib/jsonc-edit.mjs";

test("addToArray keeps the trailing comma of the root object on the new key", () => {
	const { text, added } = addToArray('{\n  "a": 1,\n}', "instructions", ["x"]);
	assert.equal(text, '{\n  "a": 1,\n  "instructions": [\n    "x"\n  ],\n}');
	assert.deepEqual(added, ["x"]);
	assert.deepEqual(parseJsonc(text), { a: 1, instructions: ["x"] });
});

test("addToArray adds no trailing comma when the root object has none", () => {
	const { text } = addToArray('{\n  "a": 1\n}', "instructions", ["x"]);
	assert.equal(text, '{\n  "a": 1,\n  "instructions": [\n    "x"\n  ]\n}');
	assert.deepEqual(parseJsonc(text), { a: 1, instructions: ["x"] });
});

test("removeFromArray after addToArray leaves the key as []", () => {
	const { text: added } = addToArray('{\n  "a": 1,\n}', "instructions", ["x"]);
	const { text, removed } = removeFromArray(added, "instructions", ["x"]);
	assert.deepEqual(removed, ["x"]);
	assert.deepEqual(parseJsonc(text), { a: 1, instructions: [] });
});

test("addToArray keeps comments outside the edited key", () => {
	const input = '{\n  // keep the line comment\n  "a": 1, /* keep the block comment */\n}';
	const { text } = addToArray(input, "instructions", ["x"]);
	assert.ok(text.includes("// keep the line comment"));
	assert.ok(text.includes("/* keep the block comment */"));
	assert.deepEqual(parseJsonc(text), { a: 1, instructions: ["x"] });
});

test("setObjectPath sets a nested path in JSONC with comments and a trailing comma", () => {
	const input = '{\n  // keep\n  "a": 1, /* and this */\n  "mcp": {\n    "old": { "type": "local" },\n  },\n}\n';
	const text = setObjectPath(input, ["mcp", "new"], { type: "remote", url: "https://x" });
	assert.ok(text.includes("// keep") && text.includes("/* and this */"));
	assert.ok(text.startsWith('{\n  // keep\n  "a": 1, /* and this */\n  "mcp": {\n    "old": { "type": "local" },\n'));
	assert.deepEqual(parseJsonc(text), { a: 1, mcp: { old: { type: "local" }, new: { type: "remote", url: "https://x" } } });
});

test("setObjectPath creates missing containers on the way", () => {
	const text = setObjectPath('{\n  "a": 1\n}\n', ["mcp", "s", "type"], "local");
	assert.deepEqual(parseJsonc(text), { a: 1, mcp: { s: { type: "local" } } });
});

test("setObjectPath starts a new file from missing or empty text", () => {
	const expected = '{\n  "mcp": {\n    "s": {\n      "type": "local"\n    }\n  }\n}\n';
	assert.equal(setObjectPath(undefined, ["mcp", "s", "type"], "local"), expected);
	assert.equal(setObjectPath("  \n", ["mcp", "s", "type"], "local"), expected);
});

test("setObjectPath overwrites an existing value and leaves the rest", () => {
	const input = '{\n  "a": 1, // note\n  "b": [1, 2]\n}\n';
	assert.equal(setObjectPath(input, ["a"], 2), '{\n  "a": 2, // note\n  "b": [1, 2]\n}\n');
});

test("setObjectPath throws on invalid JSONC, a non-object root or a non-object step", () => {
	assert.throws(() => setObjectPath('{"a": ', ["a"], 1));
	assert.throws(() => setObjectPath("[1]", ["a"], 1), /does not hold a JSON object/);
	assert.throws(() => setObjectPath('{"a": 1}', ["a", "b"], 1), /a is not an object/);
	assert.throws(() => setObjectPath("{}", [], 1), /empty path/);
});

test("deleteObjectPath prunes the created containers so set then delete restores the bytes", () => {
	for (const input of ['{\n  // c\n  "a": 1,\n}\n', '{\n  "a": 1\n}\n', '{"a": 1}']) {
		const set = setObjectPath(input, ["mcp", "s"], { type: "local", command: ["x"] });
		assert.notEqual(set, input);
		assert.equal(deleteObjectPath(set, ["mcp", "s"], [["mcp"]]), input);
	}
});

test("deleteObjectPath keeps a container that existed before", () => {
	const input = '{\n  "mcp": {\n    "old": 1\n  }\n}\n';
	const set = setObjectPath(input, ["mcp", "s"], 2);
	assert.equal(deleteObjectPath(set, ["mcp", "s"], []), input);
	const only = '{\n  "mcp": {\n    "s": 2\n  }\n}\n';
	assert.deepEqual(parseJsonc(deleteObjectPath(only, ["mcp", "s"], [])), { mcp: {} });
});

test("deleteObjectPath throws on an absent path or invalid JSONC", () => {
	assert.throws(() => deleteObjectPath('{"a": 1}', ["b"]), /b is not there/);
	assert.throws(() => deleteObjectPath('{"a": 1}', ["a", "b"]), /a.b is not there/);
	assert.throws(() => deleteObjectPath('{"a": ', ["a"]));
});
