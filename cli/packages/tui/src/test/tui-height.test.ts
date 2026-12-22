// A frame must fit the terminal: Ink cannot redraw one that is taller, so it flickers and scrolls. A long list with a long
// description and a marked row is the tallest frame; this guards the lines app.tsx keeps free around the list (`height`).
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, test } from "vitest";
import { createUi, KEYS, stripAnsi } from "./helpers/tui.js";

let ui: ReturnType<typeof createUi> | undefined;
afterEach(() => {
  ui?.stop();
  ui = undefined;
});

const lines = () => stripAnsi(ui!.raw()).trimEnd().split("\n").length;

describe("frame height", () => {
  for (const cols of [80, 118, 160]) {
    for (const rows of [30, 50]) {
      // biome-ignore lint/suspicious/noLoopFunc: vitest runs the tests one after another; `ui` is the open one, for afterEach
      test(`every tab fits ${cols}x${rows}`, async () => {
        ui = createUi({
          size: { cols, rows },
          setup: (fx) => {
            // A library skill has the longest details: its own lines, a note that wraps and the description.
            const shelf = join(fx.configDir, "skill-shelf", "aaa", "long");
            mkdirSync(shelf, { recursive: true });
            writeFileSync(
              join(shelf, "SKILL.md"),
              `---\nname: long\ndescription: ${"Sample words. ".repeat(60)}\nargument-hint: "[what]"\n---\n`
            );
            for (let index = 0; index < 60; index += 1) {
              const dir = join(fx.configDir, "skills", `many-${index}`);
              mkdirSync(dir, { recursive: true });
              writeFileSync(
                join(dir, "SKILL.md"),
                `---\nname: many-${index}\ndescription: ${"Sample words. ".repeat(20)}\n---\n`
              );
            }
          },
        });
        await ui.ready();
        for (let tab = 1; tab <= 8; tab += 1) {
          await ui.press(String(tab));
          assert.ok(lines() <= rows, `tab ${tab}: ${lines()} lines`);
        }
        await ui.press("1");
        await ui.press(KEYS.enter, KEYS.down);
        await ui.until(/Sample words/);
        assert.ok(lines() <= rows, `library skill: ${lines()} lines`);
        await ui.press("x");
        await ui.until(/preview|remove/i);
        assert.ok(lines() <= rows, `preview: ${lines()} lines`);
        await ui.press("n");
        for (let step = 0; step < 12; step += 1) {
          await ui.press(KEYS.down);
          assert.ok(lines() <= rows, `step ${step}: ${lines()} lines`);
        }
        await ui.press("*");
        assert.ok(lines() <= rows, `marked: ${lines()} lines`);
      });
    }
  }
});
