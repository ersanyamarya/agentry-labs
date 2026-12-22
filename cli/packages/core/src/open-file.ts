// Opens a file agentry lists in a windowed editor, for the web UI: $VISUAL, then $EDITOR, unless it is one that needs a
// terminal; else the system's default text editor. (The terminal UI hands its terminal to $EDITOR instead: tui/editor.ts.)

import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import { basename } from "node:path";
import { messages } from "./messages.js";

const T = messages().core.openFile;

const NEEDS_TERMINAL = new Set(
  "vi vim nvim view nano pico micro emacs ed ex hx helix kak joe ne mg".split(
    " "
  )
);

// Split on spaces and run without a shell, so "code -w" works and nothing in it is expanded.
export const windowedEditor = (
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform
): string[] => {
  for (const value of [env.VISUAL, env.EDITOR]) {
    const parts = (value ?? "").trim().split(/\s+/).filter(Boolean);
    if (parts[0] && !NEEDS_TERMINAL.has(basename(parts[0]))) {
      return parts;
    }
  }
  return platform === "darwin" ? ["open", "-t"] : ["xdg-open"];
};

// Resolves with the error code when the command could not start. Detached: closing agentry leaves the editor open.
export type Launch = (
  command: string,
  args: string[]
) => Promise<string | undefined>;

const launchDetached: Launch = (command, args) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.once("error", (error: NodeJS.ErrnoException) =>
      resolve(error.code ?? "error")
    );
    child.once("spawn", () => {
      child.unref();
      resolve(undefined);
    });
  });

export interface OpenFileOptions {
  env?: NodeJS.ProcessEnv;
  launch?: Launch;
  platform?: NodeJS.Platform;
}

const isFile = (file: string) => {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

// `listed` holds every file the screens show; any other path is refused, so a caller cannot name an arbitrary file.
export const openFile = async (
  file: string,
  listed: ReadonlySet<string>,
  {
    env = process.env,
    launch = launchDetached,
    platform = process.platform,
  }: OpenFileOptions = {}
): Promise<{ ok: boolean; text: string }> => {
  if (!listed.has(file)) {
    return { ok: false, text: T.notListed(file) };
  }
  if (!isFile(file)) {
    return { ok: false, text: T.missing(file) };
  }
  const [command = "", ...args] = windowedEditor(env, platform);
  const error = await launch(command, [...args, file]);
  return error === undefined
    ? { ok: true, text: T.opened(basename(file)) }
    : { ok: false, text: T.failed(command, error) };
};
