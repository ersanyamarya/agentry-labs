// What each Claude Code log and OpenCode session says about use, kept in <cacheDir>/usage.json so that only new or changed
// ones are read again, and so that `status`, `doctor` and the UIs can show use without reading any.
// It holds names, ids, times and folders (see usage-claude.ts), mode 0600. A log counts as unchanged while its size and
// modified time are the same; one that is gone is dropped.

import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { atomicWrite } from "./fix.js";
import { isObject, readJson } from "./inventory/common.js";
import type { Paths } from "./paths.js";
import {
  claudeLogs,
  type LogUses,
  readClaudeLog,
  type Use,
} from "./usage-claude.js";
import { openOpenCode } from "./usage-opencode.js";

export const DAY = 24 * 60 * 60 * 1000;
export const DEFAULT_DAYS = 30;
const SCHEMA = 2;
const KINDS = ["skill", "command", "mcp", "call"] as const;
/** How an OpenCode session is named among the logs. */
const SESSION = "opencode:";

// Names, folders and sessions repeat a lot, so a row holds their place in `strings`:
// [kind, name, id, time, folder, session].
type Row = [number, number, string, number, number, number];
interface Entry {
  first: number | null;
  mtime: number;
  rows: Row[];
  size: number;
}
type Known = LogUses & Pick<Entry, "mtime" | "size">;

/** What was true of a whole reading. */
interface Reading {
  /** When the logs were read. */
  at: number;
  /** There are logs from before the shortest period kept here. */
  older: boolean;
  /** Whether OpenCode's database could be read. */
  opencode: boolean;
  /** Logs that could not be read. */
  unreadable: number;
}
interface Cache extends Reading {
  known: Map<string, Known>;
}

export interface LogsRead extends Reading {
  /** The first dated line of the logs in the period; null when there is none. */
  first: number | null;
  /** Claude Code logs changed since the start of the period. */
  logs: number;
  /** OpenCode sessions changed since then. */
  sessions: number;
  /** The start of the period. */
  since: number;
  /** Every use in those logs, also from before the period; repeated ids are still in. */
  uses: Use[];
}

const decode = (saved: unknown): Cache | null => {
  if (
    !(
      isObject(saved) &&
      isObject(saved.logs) &&
      Array.isArray(saved.strings) &&
      typeof saved.at === "number"
    ) ||
    saved.schema !== SCHEMA
  ) {
    return null;
  }
  const strings = saved.strings as string[];
  const known = new Map<string, Known>();
  try {
    for (const [file, entry] of Object.entries(
      saved.logs as Record<string, Entry>
    )) {
      known.set(file, {
        size: entry.size,
        mtime: entry.mtime,
        first: entry.first,
        uses: entry.rows.map(([kind, name, id, time, folder, session]) => ({
          kind: KINDS[kind] as Use["kind"],
          name: strings[name] as string,
          id,
          time,
          folder: strings[folder] as string,
          session: strings[session] as string,
        })),
      });
    }
  } catch {
    // Not what agentry wrote; read the logs again.
    return null;
  }
  return {
    known,
    at: saved.at,
    older: saved.older === true,
    opencode: saved.opencode === true,
    unreadable: Number(saved.unreadable) || 0,
  };
};

const encode = ({ known, ...reading }: Cache): string => {
  const places = new Map<string, number>();
  const place = (text: string): number => {
    const at = places.get(text) ?? places.size;
    places.set(text, at);
    return at;
  };
  const logs: Record<string, Entry> = {};
  for (const [file, { size, mtime, first, uses }] of known) {
    logs[file] = {
      size,
      mtime,
      first,
      rows: uses.map((use) => [
        KINDS.indexOf(use.kind),
        place(use.name),
        use.id,
        use.time,
        place(use.folder),
        place(use.session),
      ]),
    };
  }
  return `${JSON.stringify({ schema: SCHEMA, ...reading, strings: [...places.keys()], logs })}\n`;
};

// The part of a reading that belongs to the period starting at `since`. A log from before it cannot hold a later use.
const inPeriod = ({ known, ...reading }: Cache, since: number): LogsRead => {
  const result: LogsRead = {
    ...reading,
    first: null,
    logs: 0,
    sessions: 0,
    since,
    uses: [],
  };
  for (const [file, { mtime, first, uses }] of known) {
    if (mtime < since) {
      result.older = true;
      continue;
    }
    result[file.startsWith(SESSION) ? "sessions" : "logs"] += 1;
    if (first !== null) {
      result.first = Math.min(result.first ?? first, first);
    }
    for (const use of uses) {
      result.uses.push(use);
    }
  }
  return result;
};

export const createUsageStore = (
  paths: Pick<Paths, "cacheDir" | "configDir" | "opencodeDb">,
  { readLog = readClaudeLog }: { readLog?: typeof readClaudeLog } = {}
) => {
  const file = join(paths.cacheDir, "usage.json");

  const readClaude = async (
    cache: Cache,
    since: number,
    old?: Cache,
    signal?: AbortSignal
  ) => {
    for (const log of claudeLogs(paths)) {
      signal?.throwIfAborted();
      const entry = old?.known.get(log);
      try {
        const { size, mtimeMs: mtime } = statSync(log);
        const same = entry?.size === size && entry.mtime === mtime;
        if (entry && same) {
          cache.known.set(log, entry);
        } else if (mtime < since) {
          cache.older = true;
        } else {
          cache.known.set(log, { ...(await readLog(log)), size, mtime });
        }
      } catch {
        cache.unreadable += 1;
      }
    }
  };

  const readOpenCode = async (
    cache: Cache,
    since: number,
    old?: Cache,
    signal?: AbortSignal
  ) => {
    const db = openOpenCode(paths.opencodeDb);
    if (!db) {
      return;
    }
    cache.opencode = true;
    try {
      for (const { id, updated: mtime, idle: size } of db.sessions) {
        if (signal?.aborted) {
          break;
        }
        const key = `${SESSION}${id}`;
        const entry = old?.known.get(key);
        if (entry?.size === size && entry.mtime === mtime) {
          cache.known.set(key, entry);
        } else if (mtime < since) {
          cache.older = true;
        } else {
          cache.known.set(key, {
            first: db.first,
            uses: db.read(id),
            size,
            mtime,
          });
          // SQLite answers without waiting, so let a UI draw between two sessions.
          await setImmediate();
        }
      }
    } catch {
      // Half an answer would look like less use than there was.
      cache.opencode = false;
      for (const key of [...cache.known.keys()]) {
        if (key.startsWith(SESSION)) {
          cache.known.delete(key);
        }
      }
    } finally {
      db.close();
    }
  };

  /** Reads what is new since the last time and returns the uses from `since` on. Rejects when `signal` stops it. */
  const read = async (
    since: number,
    at = Date.now(),
    signal?: AbortSignal
  ): Promise<LogsRead> => {
    // Always enough for the default period, which is the one `cached` answers for.
    const start = Math.min(since, at - DEFAULT_DAYS * DAY);
    const old = decode(readJson(file, [])) ?? undefined;
    const cache: Cache = {
      at,
      known: new Map(),
      older: false,
      opencode: false,
      unreadable: 0,
    };
    await readClaude(cache, start, old, signal);
    await readOpenCode(cache, start, old, signal);
    signal?.throwIfAborted();
    try {
      mkdirSync(paths.cacheDir, { recursive: true });
      atomicWrite(file, encode(cache));
    } catch {
      // A cache that cannot be written only costs speed.
    }
    return inPeriod(cache, since);
  };

  /** The default period as it was last read, without opening a log; null when nothing was read yet. */
  const cached = (): LogsRead | null => {
    const cache = decode(readJson(file, []));
    return cache && inPeriod(cache, cache.at - DEFAULT_DAYS * DAY);
  };

  return { cached, read };
};
