// What the stdio and HTTP connections of mcp-probe.ts share: the protocol versions, the connection shape and its errors.
// Error messages never quote what a server sent: it may hold secrets.

export const MODERN = "2026-07-28";
export const LEGACY = "2025-11-25";

export type Json = Record<string, unknown>;

export interface Connection {
  notify: (method: string) => void;
  request: (method: string, params: Json) => Promise<Json>;
  stop: () => Promise<void>;
}

/** The server answered this request with an error. */
export class RpcError extends Error {
  readonly data: unknown;
  constructor(data?: unknown, message = "the server answered with an error") {
    super(message);
    this.data = data;
  }
}

export const wait = (ms: number): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, ms).unref();
  });
