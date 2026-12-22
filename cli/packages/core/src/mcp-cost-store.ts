// The last `agentry mcp cost` result of each server, kept in <cacheDir>/mcp-cost.json so `status` can show it offline.
// It holds counts, dates and a hash of the MASKED config (plus whether tools are deferred): no command, URL or secret.
// A different hash means the config changed since; the numbers are then `stale`.

import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { atomicWrite } from "./fix.js";
import { isObject, readJson } from "./inventory/common.js";
import type { Paths } from "./paths.js";
import type { McpServerItem, SettingsJson } from "./types.js";

const SCHEMA = 1;

export interface McpCost {
  atStart: number;
  upfront: number;
}
export interface SavedMcpCost extends McpCost {
  /** When it was measured (ISO). */
  measuredAt: string;
  /** The config changed since. */
  stale: boolean;
  tools: number;
}
type Entry = Omit<SavedMcpCost, "stale"> & { hash: string };

const sha = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const keyOf = ({ name, scope, source }: McpServerItem): string =>
  sha([name, scope, source]);

const isEntry = (value: unknown): value is Entry =>
  isObject(value) &&
  typeof value.hash === "string" &&
  typeof value.measuredAt === "string" &&
  ["atStart", "upfront", "tools"].every((key) => Number.isFinite(value[key]));

// ENABLE_TOOL_SEARCH; the shell's value wins over the one in user settings. Unset means tools are deferred.
export const toolSearch = (
  paths: Pick<Paths, "configDir">,
  env: NodeJS.ProcessEnv
): string | undefined => {
  const settings = readJson<SettingsJson>(
    join(paths.configDir, "settings.json"),
    []
  );
  const value = env.ENABLE_TOOL_SEARCH ?? settings?.env?.ENABLE_TOOL_SEARCH;
  return value === undefined ? undefined : String(value);
};

export const createMcpCostStore = (
  paths: Pick<Paths, "cacheDir" | "configDir">,
  { env = process.env }: { env?: NodeJS.ProcessEnv } = {}
) => {
  const file = join(paths.cacheDir, "mcp-cost.json");
  const read = (): Record<string, unknown> => {
    const saved = readJson<{ schema?: unknown; servers?: unknown }>(file, []);
    return saved?.schema === SCHEMA && isObject(saved.servers)
      ? saved.servers
      : {};
  };
  const hashOf = (server: McpServerItem, alwaysLoad: unknown): string =>
    sha([
      server.transport,
      server.command,
      server.args,
      server.url,
      server.env,
      server.headers,
      alwaysLoad ?? null,
      toolSearch(paths, env) !== "false",
    ]);

  // Reads the file once; the function then answers for each server.
  const load = () => {
    const saved = read();
    return (
      server: McpServerItem,
      alwaysLoad: unknown
    ): SavedMcpCost | undefined => {
      const entry = saved[keyOf(server)];
      if (!isEntry(entry)) {
        return undefined;
      }
      const { atStart, upfront, tools, measuredAt, hash } = entry;
      const stale = hash !== hashOf(server, alwaysLoad);
      return { tools, atStart, upfront, measuredAt, stale };
    };
  };

  const save = (
    measured: {
      alwaysLoad: unknown;
      cost: McpCost;
      server: McpServerItem;
      tools: number;
    }[],
    measuredAt: string
  ): void => {
    if (measured.length === 0) {
      return;
    }
    const servers = { ...read() };
    for (const { server, alwaysLoad, cost, tools } of measured) {
      servers[keyOf(server)] = {
        ...cost,
        tools,
        measuredAt,
        hash: hashOf(server, alwaysLoad),
      };
    }
    try {
      mkdirSync(paths.cacheDir, { recursive: true });
      atomicWrite(file, `${JSON.stringify({ schema: SCHEMA, servers })}\n`);
    } catch {
      // The numbers were printed; only `status` goes without them.
    }
  };

  return { load, save };
};
