import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test, vi } from "vitest";
import { openFile, windowedEditor } from "../open-file.js";

const dir = mkdtempSync(join(tmpdir(), "agentry-open-"));
const file = join(dir, "SKILL.md");
writeFileSync(file, "x");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("windowedEditor", () => {
  test("takes $VISUAL, then $EDITOR, and skips editors that need a terminal", () => {
    expect(windowedEditor({ EDITOR: "code -w" }, "darwin")).toEqual([
      "code",
      "-w",
    ]);
    expect(
      windowedEditor({ EDITOR: "code", VISUAL: "/usr/bin/vim" }, "linux")
    ).toEqual(["code"]);
    expect(windowedEditor({ EDITOR: "nano" }, "darwin")).toEqual([
      "open",
      "-t",
    ]);
    expect(windowedEditor({}, "linux")).toEqual(["xdg-open"]);
  });
});

describe("openFile", () => {
  const env = { EDITOR: "code -w" };

  test("starts the editor on a listed file, without a shell", async () => {
    const launch = vi.fn(async () => undefined);
    const result = await openFile(file, new Set([file]), { env, launch });
    expect(result.ok).toBe(true);
    expect(launch).toHaveBeenCalledWith("code", ["-w", file]);
  });

  test("refuses a file that is not listed, and a listed one that is gone", async () => {
    const launch = vi.fn(async () => undefined);
    const gone = join(dir, "gone.md");
    expect((await openFile(file, new Set(), { env, launch })).ok).toBe(false);
    expect((await openFile(gone, new Set([gone]), { env, launch })).ok).toBe(
      false
    );
    expect(launch).not.toHaveBeenCalled();
  });

  test("says when the editor cannot start", async () => {
    const result = await openFile(file, new Set([file]), {
      env: { EDITOR: "agentry-no-such-editor" },
    });
    expect(result.ok).toBe(false);
    expect(result.text).toContain("ENOENT");
  });
});
