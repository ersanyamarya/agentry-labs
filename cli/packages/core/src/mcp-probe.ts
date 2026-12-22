// Starts one stdio MCP server, or connects to an HTTP one (mcp-http.ts), reads its instructions and tool list, and stops.
// It never calls a tool. Spec: modelcontextprotocol.io/specification/2026-07-28 (transports/stdio, server/discover). That revision has no
// `initialize` handshake, so the client asks `server/discover` first and falls back to `initialize` for older servers.
// Some older servers exit on any request before `initialize`; those are started once more and get `initialize` first.
// Failure reasons never quote what the server wrote: its output may hold secrets.

import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { isObject } from "./inventory/common.js";
import { connectHttp, type McpRemote } from "./mcp-http.js";
import {
  type Connection,
  type Json,
  LEGACY,
  MODERN,
  RpcError,
  wait,
} from "./mcp-rpc.js";
import { packageVersion } from "./version.js";

const METHOD_NOT_FOUND = -32_601;
const MAX_PAGES = 100;
const STOP_GRACE_MS = 1000;

export interface McpTool {
  _meta?: unknown;
  description?: string;
  inputSchema?: unknown;
  name: string;
}

export interface McpLaunch {
  args: string[];
  command: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export type ProbeResult =
  | { ok: true; instructions: string; tools: McpTool[] }
  | { ok: false; reason: string };

export interface ProbeOptions {
  /** How long to wait for `server/discover` before also trying `initialize`. */
  discoverMs?: number;
  /** The limit for the whole probe, restarts included. */
  timeoutMs?: number;
}

export type Probe = (
  target: McpLaunch | McpRemote,
  options?: ProbeOptions
) => Promise<ProbeResult>;

// The server went away. `exited` tells an early exit from a command that could not be started.
class GoneError extends Error {
  readonly exited: boolean;
  constructor(message: string, exited: boolean) {
    super(message);
    this.exited = exited;
  }
}

// On POSIX the server leads its own process group, so a wrapper such as npx is stopped together with what it started.
const signal = (child: ChildProcess, name: NodeJS.Signals): void => {
  try {
    if (process.platform === "win32" || child.pid === undefined) {
      child.kill(name);
    } else {
      process.kill(-child.pid, name);
    }
  } catch {
    // Already gone.
  }
};

const connectStdio = ({ command, args, cwd, env }: McpLaunch): Connection => {
  const child = spawn(command, args, {
    cwd,
    env,
    stdio: ["pipe", "pipe", "ignore"],
    detached: process.platform !== "win32",
  });
  const pending = new Map<
    number,
    { resolve: (result: Json) => void; reject: (error: Error) => void }
  >();
  let nextId = 0;
  let gone: GoneError | undefined;
  let onGone: () => void = () => undefined;
  const ended = new Promise<void>((done) => {
    onGone = done;
  });
  const fail = (error: GoneError): void => {
    gone ??= error;
    for (const { reject } of pending.values()) {
      reject(gone);
    }
    pending.clear();
    onGone();
  };
  child.on("error", (error: NodeJS.ErrnoException) =>
    fail(
      new GoneError(
        error.code === "ENOENT"
          ? "command not found"
          : `could not start (${error.code ?? "unknown error"})`,
        false
      )
    )
  );
  child.on("exit", (code, by) =>
    fail(
      new GoneError(`the server stopped early (${by ?? `exit ${code}`})`, true)
    )
  );
  // A write to a server that has just exited; the exit handler reports it.
  child.stdin.on("error", () => undefined);

  const send = (message: Json): void => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  };
  createInterface({ input: child.stdout }).on("line", (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return; // Log lines some servers print to stdout.
    }
    if (!isObject(message)) {
      return;
    }
    if (typeof message.method === "string") {
      if (message.id !== undefined) {
        send(
          message.method === "ping"
            ? { id: message.id, result: {} }
            : {
                id: message.id,
                error: { code: METHOD_NOT_FOUND, message: "Method not found" },
              }
        );
      }
      return;
    }
    const waiting = pending.get(message.id as number);
    if (!waiting) {
      return;
    }
    pending.delete(message.id as number);
    if (isObject(message.error)) {
      waiting.reject(new RpcError(message.error.data));
    } else {
      waiting.resolve(isObject(message.result) ? message.result : {});
    }
  });

  return {
    notify: (method: string) => send({ method }),
    request: (method: string, params: Json): Promise<Json> =>
      new Promise((resolve, reject) => {
        if (gone) {
          reject(gone);
          return;
        }
        nextId += 1;
        pending.set(nextId, { resolve, reject });
        send({ id: nextId, method, params });
      }),
    // Close stdin, then SIGTERM, then SIGKILL. The group is signalled even after a clean exit, for leftover children.
    stop: async (): Promise<void> => {
      child.stdin.end();
      await Promise.race([ended, wait(STOP_GRACE_MS)]);
      signal(child, "SIGTERM");
      await Promise.race([ended, wait(STOP_GRACE_MS)]);
      signal(child, "SIGKILL");
      child.stdout.destroy();
    },
  };
};

const clientInfo = () => ({ name: "agentry", version: packageVersion() });
const modernMeta = () => ({
  _meta: {
    "io.modelcontextprotocol/protocolVersion": MODERN,
    "io.modelcontextprotocol/clientInfo": clientInfo(),
    "io.modelcontextprotocol/clientCapabilities": {},
  },
});

interface Session {
  info: Json;
  /** What every later request carries. */
  params: Json;
}

const initialize = async (server: Connection): Promise<Session> => {
  const info = await server.request("initialize", {
    protocolVersion: LEGACY,
    capabilities: {},
    clientInfo: clientInfo(),
  });
  server.notify("notifications/initialized");
  return { info, params: {} };
};

const versionsIn = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

// The modern session, or undefined when the server is an older one that needs `initialize`.
const discover = async (server: Connection): Promise<Session | undefined> => {
  let info: Json | undefined;
  let versions: string[];
  try {
    info = await server.request("server/discover", modernMeta());
    versions = versionsIn(info.supportedVersions);
  } catch (error) {
    if (!(error instanceof RpcError)) {
      throw error;
    }
    versions = versionsIn(isObject(error.data) ? error.data.supported : []);
  }
  if (info && versions.includes(MODERN)) {
    return { info, params: modernMeta() };
  }
  // Revisions are dates, so they compare as text.
  if (versions.length > 0 && versions.every((item) => item > MODERN)) {
    throw new Error("the server needs a newer MCP version than agentry speaks");
  }
  return undefined;
};

const open = async (
  server: Connection,
  discoverMs: number
): Promise<Session> => {
  const found = discover(server);
  const first = await Promise.race([
    found,
    wait(discoverMs).then(() => "slow" as const),
  ]);
  if (first === undefined) {
    return initialize(server);
  }
  if (first !== "slow") {
    return first;
  }
  // No answer yet: an older server that ignores the question, or a slow start. Whichever succeeds first decides.
  return Promise.any([
    found.then((session) => session ?? Promise.reject(new Error("older"))),
    initialize(server),
  ]).catch((error: AggregateError) => {
    throw error.errors.at(-1);
  });
};

const listTools = async (
  server: Connection,
  { info, params }: Session
): Promise<McpTool[]> => {
  if (!(isObject(info.capabilities) && info.capabilities.tools)) {
    return [];
  }
  const tools: McpTool[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await server.request("tools/list", {
      ...params,
      ...(cursor === undefined ? {} : { cursor }),
    });
    for (const tool of Array.isArray(page.tools) ? page.tools : []) {
      if (isObject(tool) && typeof tool.name === "string") {
        tools.push(tool as unknown as McpTool);
      }
    }
    cursor = typeof page.nextCursor === "string" ? page.nextCursor : undefined;
    if (cursor !== undefined && (seen.has(cursor) || seen.size >= MAX_PAGES)) {
      throw new Error("the tool list never ends");
    }
    seen.add(cursor ?? "");
  } while (cursor !== undefined);
  return tools;
};

const attempt = async (
  target: McpLaunch | McpRemote,
  start: (server: Connection) => Promise<Session>,
  deadline: Promise<never>
): Promise<ProbeResult> => {
  const server = "url" in target ? connectHttp(target) : connectStdio(target);
  try {
    const work = async (): Promise<ProbeResult> => {
      const session = await start(server);
      const { instructions } = session.info;
      return {
        ok: true,
        instructions: typeof instructions === "string" ? instructions : "",
        tools: await listTools(server, session),
      };
    };
    return await Promise.race([work(), deadline]);
  } finally {
    await server.stop();
  }
};

export const probeServer: Probe = async (
  target,
  { timeoutMs = 15_000, discoverMs = 3000 } = {}
) => {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`no answer in ${timeoutMs / 1000} s`)),
      timeoutMs
    );
  });
  // The deadline can pass while a server is being stopped, when nothing is waiting on it.
  deadline.catch(() => undefined);
  try {
    return await attempt(
      target,
      (server) => open(server, discoverMs),
      deadline
    ).catch((error: unknown) => {
      if (error instanceof GoneError && error.exited) {
        return attempt(target, initialize, deadline);
      }
      throw error;
    });
  } catch (error) {
    return { ok: false, reason: (error as Error).message };
  } finally {
    clearTimeout(timer);
  }
};
