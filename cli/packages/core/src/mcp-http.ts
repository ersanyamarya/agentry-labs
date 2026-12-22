// A Streamable HTTP connection to one MCP server, for mcp-probe.ts.
// Spec: modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http, and the 2025-11-25 revision for
// older servers (a session id header, ended with DELETE). Redirects are not followed: fetch would send the server's own
// headers, API keys included, to wherever it points.

import { isObject } from "./inventory/common.js";
import {
  type Connection,
  type Json,
  LEGACY,
  MODERN,
  RpcError,
  wait,
} from "./mcp-rpc.js";

const STOP_MS = 1000;

export interface McpRemote {
  headers: Record<string, string>;
  url: string;
}

// The answer to request `id` in an event stream; notifications before it are skipped.
const fromEvents = async (
  body: ReadableStream<Uint8Array>,
  id: number
): Promise<unknown> => {
  const decoder = new TextDecoder();
  let text = "";
  for await (const chunk of body) {
    text += decoder.decode(chunk, { stream: true });
    const events = text.split(/\r?\n\r?\n/);
    text = events.pop() ?? "";
    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      const message = parse(data);
      if (isObject(message) && message.id === id && !message.method) {
        return message;
      }
    }
  }
  return undefined;
};

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const refusal = (status: number, hasKey: boolean): string | undefined => {
  if (status === 401 || status === 403) {
    return hasKey
      ? `the server refused the configured headers (HTTP ${status})`
      : `needs login (HTTP ${status}); agentry does not read Claude's saved logins`;
  }
  return status >= 300 && status < 400
    ? "the URL redirects; put the final URL in the config"
    : undefined;
};

export const connectHttp = ({ url, headers }: McpRemote): Connection => {
  const abort = new AbortController();
  let nextId = 0;
  let version = LEGACY;
  let session: string | undefined;

  const call = async (
    method: string,
    message: Json,
    modern: boolean
  ): Promise<Response> => {
    const send = () =>
      fetch(url, {
        method: "POST",
        redirect: "manual",
        signal: abort.signal,
        headers: {
          ...headers,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          ...(method === "initialize"
            ? {}
            : { "mcp-protocol-version": modern ? MODERN : version }),
          ...(modern ? { "mcp-method": method } : {}),
          ...(session ? { "mcp-session-id": session } : {}),
        },
        body: JSON.stringify({ jsonrpc: "2.0", method, ...message }),
      });
    try {
      // One retry for a dropped connection; every request here only reads, so sending it twice is harmless.
      return await send().catch((error: unknown) => {
        if (abort.signal.aborted) {
          throw error;
        }
        return send();
      });
    } catch (cause) {
      throw new Error("could not connect", { cause });
    }
  };

  return {
    notify: (method) => {
      call(method, {}, false)
        .then((response) => response.body?.cancel())
        .catch(() => undefined);
    },
    request: async (method, params) => {
      nextId += 1;
      const id = nextId;
      const response = await call(method, { id, params }, "_meta" in params);
      const refused = refusal(response.status, Object.keys(headers).length > 0);
      if (refused) {
        throw new Error(refused);
      }
      const events = response.headers
        .get("content-type")
        ?.includes("text/event-stream");
      const message =
        events && response.body
          ? await fromEvents(response.body, id)
          : parse(await response.text());
      if (isObject(message) && isObject(message.error)) {
        throw new RpcError(message.error.data);
      }
      if (!(response.ok && isObject(message) && isObject(message.result))) {
        throw new RpcError(
          undefined,
          response.ok
            ? "the answer was not MCP"
            : `the server answered HTTP ${response.status}`
        );
      }
      if (method === "initialize") {
        session = response.headers.get("mcp-session-id") ?? undefined;
        if (typeof message.result.protocolVersion === "string") {
          version = message.result.protocolVersion;
        }
      }
      return message.result;
    },
    stop: async () => {
      if (session) {
        await Promise.race([
          fetch(url, {
            method: "DELETE",
            redirect: "manual",
            signal: abort.signal,
            headers: {
              ...headers,
              "mcp-protocol-version": version,
              "mcp-session-id": session,
            },
          }).catch(() => undefined),
          wait(STOP_MS),
        ]);
      }
      abort.abort();
    },
  };
};
