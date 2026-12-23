// Which skills and MCP servers were used in OpenCode, read from its database (opencode.db). It is opened read-only, and
// the queries return names, ids, times and folders only: no prompt, argument, code or result ever leaves SQLite.
//
// OpenCode calls MCP tools inside its `execute` tool and lists them in that call's metadata as "server.tool". A script
// that calls one server many times is one use of it. A server set to `codemode: false` gets tools of its own, named like
// a plugin's tools, so those calls cannot be told apart and are not counted.

import { existsSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { NAME, openCodeServer, type Use } from "./usage-claude.js";

export interface OpenCodeSession {
  id: string;
  /** Changes whenever the session does. */
  idle: number;
  updated: number;
}
export interface OpenCodeLogs {
  close: () => void;
  /** The time of the first session; null when there is none. */
  first: number | null;
  read: (session: string) => Use[];
  sessions: OpenCodeSession[];
}

// Node 22 has SQLite but warns that it is experimental, which would land in the middle of a command's output.
const loadSqlite = () => {
  const { emitWarning } = process;
  process.emitWarning = () => undefined;
  try {
    return process.getBuiltinModule("node:sqlite");
  } finally {
    process.emitWarning = emitWarning;
  }
};

const SESSIONS = `
  SELECT id, time_updated AS updated, coalesce(time_idle, 0) AS idle, time_created AS created
  FROM session_v2`;
const CALLS = `
  SELECT p.call_id AS id, p.time_created AS time, s.directory AS folder,
    json_extract(p.data, '$.name') AS tool,
    CASE json_extract(p.data, '$.name') WHEN 'skill' THEN json_extract(p.data, '$.state.input.id') END AS skill,
    json_type(p.data, '$.state.metadata.toolCalls') AS listed,
    (SELECT json_group_array(DISTINCT substr(json_extract(value, '$.tool'), 1, instr(json_extract(value, '$.tool'), '.') - 1))
      FROM json_each(p.data, '$.state.metadata.toolCalls')) AS servers
  FROM session_part p JOIN session_v2 s ON s.id = p.session_id
  WHERE p.session_id = ? AND p.type = 'tool' AND p.call_id IS NOT NULL
    AND json_extract(p.data, '$.name') IN ('execute', 'skill')`;

/** Null when it cannot be measured: no database, no SQLite in this Node, or not the tables agentry knows. */
export const openOpenCode = (file: string): OpenCodeLogs | null => {
  if (!existsSync(file)) {
    return null;
  }
  let db: DatabaseSync | undefined;
  try {
    db = new (loadSqlite().DatabaseSync)(file, { readOnly: true });
    const calls = db.prepare(CALLS);
    const rows = db.prepare(SESSIONS).all() as unknown as (OpenCodeSession & {
      created: number;
    })[];
    const read = (session: string): Use[] =>
      calls.all(session).flatMap((row): Use[] => {
        const base = {
          id: String(row.id),
          time: Number(row.time),
          folder: String(row.folder),
          session,
        };
        if (row.tool === "skill") {
          return typeof row.skill === "string" && NAME.test(row.skill)
            ? [{ ...base, kind: "skill", name: row.skill }]
            : [];
        }
        if (row.listed !== "array") {
          return [];
        }
        const servers = JSON.parse(String(row.servers)) as (string | null)[];
        return [
          // Says that this call is known here, so that its copy in Claude Code's log is not counted as well.
          { ...base, kind: "call", name: "execute" },
          ...servers.flatMap((server): Use[] => {
            const use = server ? openCodeServer(server) : null;
            return use ? [{ ...base, ...use }] : [];
          }),
        ];
      });
    return {
      close: () => db?.close(),
      first: rows.reduce<number | null>(
        (first, { created }) => Math.min(first ?? created, created),
        null
      ),
      read,
      sessions: rows.map(({ id, updated, idle }) => ({ id, updated, idle })),
    };
  } catch {
    db?.close();
    return null;
  }
};
