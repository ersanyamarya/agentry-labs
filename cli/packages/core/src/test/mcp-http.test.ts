import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, test } from "vitest";
import { probeServer } from "../mcp-probe.js";

interface Seen {
  body: any;
  headers: IncomingMessage["headers"];
  method?: string;
}
interface Reply {
  body?: unknown;
  headers?: Record<string, string>;
  status?: number;
  text?: string;
}

const servers: Server[] = [];
// How many requests the next server cuts off without an answer.
let drops = 0;
afterEach(() => {
  drops = 0;
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

const serve = async (answer: (seen: Seen) => Reply) => {
  const seen: Seen[] = [];
  const server = createServer(async (request, response) => {
    let text = "";
    for await (const chunk of request) {
      text += chunk;
    }
    const entry = {
      method: request.method,
      headers: request.headers,
      body: text ? JSON.parse(text) : undefined,
    };
    seen.push(entry);
    if (drops > 0) {
      drops -= 1;
      request.socket.destroy();
      return;
    }
    const reply = answer(entry);
    response.writeHead(reply.status ?? 200, {
      "content-type": "application/json",
      ...reply.headers,
    });
    response.end(reply.text ?? JSON.stringify(reply.body ?? ""));
  });
  servers.push(server);
  await new Promise<void>((done) => {
    server.listen(0, "127.0.0.1", done);
  });
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/mcp`, seen };
};

const result = (id: unknown, value: unknown) => ({
  jsonrpc: "2.0",
  id,
  result: value,
});
const info = { capabilities: { tools: {} }, instructions: "hi" };
const tools = { tools: [{ name: "alpha" }] };
const key = { "X-Key": "secret-key" };

describe("probeServer over HTTP", () => {
  test("a modern server: version and method headers, no initialize", async () => {
    const { url, seen } = await serve(({ body }) => ({
      body: result(
        body.id,
        body.method === "tools/list"
          ? tools
          : { ...info, supportedVersions: ["2026-07-28"] }
      ),
    }));
    const found = await probeServer({ url, headers: key });
    assert.ok(found.ok, JSON.stringify(found));
    assert.equal(found.tools.length, 1);
    assert.deepEqual(
      seen.map(({ headers }) => [
        headers["mcp-method"],
        headers["mcp-protocol-version"],
        headers["x-key"],
      ]),
      [
        ["server/discover", "2026-07-28", "secret-key"],
        ["tools/list", "2026-07-28", "secret-key"],
      ]
    );
  });

  test("an older server: initialize, session id, event streams, then DELETE", async () => {
    const { url, seen } = await serve(({ method, headers, body }): Reply => {
      if (method === "DELETE" || body.id === undefined) {
        return { status: 202, text: "" };
      }
      if (body.method === "initialize") {
        return {
          headers: { "mcp-session-id": "s1" },
          body: result(body.id, { ...info, protocolVersion: "2025-06-18" }),
        };
      }
      if (headers["mcp-session-id"] !== "s1") {
        return { status: 400, text: "no session" };
      }
      const note = { jsonrpc: "2.0", method: "notifications/message" };
      return {
        headers: { "content-type": "text/event-stream" },
        text: `event: message\ndata: ${JSON.stringify(note)}\n\nevent: message\r\ndata: ${JSON.stringify(result(body.id, tools))}\r\n\r\n`,
      };
    });
    const found = await probeServer({ url, headers: {} });
    assert.ok(found.ok, JSON.stringify(found));
    assert.equal(found.tools.length, 1);
    const listed = seen.find(({ body }) => body?.method === "tools/list");
    assert.equal(listed?.headers["mcp-protocol-version"], "2025-06-18");
    assert.equal(seen.at(-1)?.method, "DELETE");
  });

  test.each([
    [{}, /needs login \(HTTP 401\)/],
    [key, /refused the configured headers \(HTTP 401\)/],
  ])("401 says what to do (headers %o)", async (headers, reason) => {
    const { url, seen } = await serve(() => ({ status: 401 }));
    const found = await probeServer({ url, headers });
    assert.ok(!found.ok);
    assert.match(found.reason, reason);
    assert.equal(seen.length, 1);
  });

  test("a redirect is not followed, so the keys go nowhere else", async () => {
    const other = await serve(() => ({}));
    const { url } = await serve(() => ({
      status: 307,
      headers: { location: other.url },
    }));
    const found = await probeServer({ url, headers: key });
    assert.ok(!found.ok);
    assert.match(found.reason, /redirects/);
    assert.equal(other.seen.length, 0);
  });

  test("a page that is not MCP, a server error and a dead port", async () => {
    const reasonOf = async (reply: Reply) => {
      const { url } = await serve(() => reply);
      const found = await probeServer({ url, headers: {} });
      return found.ok ? "ok" : found.reason;
    };
    assert.match(await reasonOf({ text: "<html>" }), /not MCP/);
    assert.match(await reasonOf({ status: 500 }), /HTTP 500/);
    const found = await probeServer({ url: "http://127.0.0.1:1", headers: {} });
    assert.deepEqual(found, { ok: false, reason: "could not connect" });
  });

  test("a dropped connection is tried once more", async () => {
    drops = 1;
    const { url } = await serve(({ body }) => ({
      body: result(body.id, {
        ...info,
        ...tools,
        supportedVersions: ["2026-07-28"],
      }),
    }));
    const found = await probeServer({ url, headers: {} });
    assert.ok(found.ok, JSON.stringify(found));
  });
});
