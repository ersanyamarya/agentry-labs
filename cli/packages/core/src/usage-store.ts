// What each Claude Code log says about use, kept in <cacheDir>/usage.json so that only new or changed logs are read again.
// It holds names, ids, times and folders (see usage-claude.ts), mode 0600. A log counts as unchanged while its size and
// modified time are the same; one that is gone is dropped.

import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite } from "./fix.js";
import { isObject, readJson } from "./inventory/common.js";
import type { Paths } from "./paths.js";
import {
  claudeLogs,
  type LogUses,
  readClaudeLog,
  type Use,
} from "./usage-claude.js";

const SCHEMA = 1;
const KINDS = ["skill", "command", "mcp"] as const;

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

export interface LogsRead {
  /** The first dated line of the logs that were read. */
  first: number | null;
  /** Logs changed since the start of the period. */
  logs: number;
  /** There are logs from before the period, so it is not cut short by the first one. */
  older: boolean;
  /** Logs that could not be read. */
  unreadable: string[];
  /** Every use in those logs, also from before the period; repeated ids are still in. */
  uses: Use[];
}

const decode = (saved: unknown): Map<string, Known> => {
  const known = new Map<string, Known>();
  if (
    !(
      isObject(saved) &&
      isObject(saved.logs) &&
      Array.isArray(saved.strings)
    ) ||
    saved.schema !== SCHEMA
  ) {
    return known;
  }
  const strings = saved.strings as string[];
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
    return known;
  } catch {
    // Not what agentry wrote; read the logs again.
    return new Map();
  }
};

const encode = (known: Map<string, Known>): string => {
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
  return `${JSON.stringify({ schema: SCHEMA, strings: [...places.keys()], logs })}\n`;
};

export const createUsageStore = (
  paths: Pick<Paths, "cacheDir" | "configDir">,
  { readLog = readClaudeLog }: { readLog?: typeof readClaudeLog } = {}
) => {
  const file = join(paths.cacheDir, "usage.json");

  /** The uses in every log changed at or after `since`. Older logs cannot hold a later use, so they are not opened. */
  const read = async (since: number): Promise<LogsRead> => {
    const known = decode(readJson(file, []));
    const kept = new Map<string, Known>();
    const result: LogsRead = {
      first: null,
      logs: 0,
      older: false,
      unreadable: [],
      uses: [],
    };
    let changed = false;
    for (const log of claudeLogs(paths)) {
      let entry = known.get(log);
      try {
        const { size, mtimeMs: mtime } = statSync(log);
        const same = entry?.size === size && entry.mtime === mtime;
        if (mtime < since) {
          result.older = true;
          if (entry && same) {
            kept.set(log, entry);
          }
          continue;
        }
        if (!(entry && same)) {
          entry = { ...(await readLog(log)), size, mtime };
          changed = true;
        }
      } catch {
        result.unreadable.push(log);
        continue;
      }
      kept.set(log, entry);
      result.logs += 1;
      result.first = Math.min(
        result.first ?? Number.POSITIVE_INFINITY,
        entry.first ?? Number.POSITIVE_INFINITY
      );
      for (const use of entry.uses) {
        result.uses.push(use);
      }
    }
    if (!Number.isFinite(result.first)) {
      result.first = null;
    }
    if (changed || kept.size !== known.size) {
      try {
        mkdirSync(paths.cacheDir, { recursive: true });
        atomicWrite(file, encode(kept));
      } catch {
        // A cache that cannot be written only costs speed.
      }
    }
    return result;
  };

  return { read };
};
