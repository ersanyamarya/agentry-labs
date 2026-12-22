// A small stdio MCP server for tests. FAKE_MCP picks how it behaves:
//   modern   speaks 2026-07-28 (server/discover)      legacy   needs initialize, errors on anything before it
//   strict   exits on any request before initialize   silent   ignores requests before initialize
//   mute     never answers                            crash    exits at once
//   loop     tools/list repeats its cursor            newer    only speaks a later revision
// FAKE_MCP_LOG collects the methods it received, one per line.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const mode = process.env.FAKE_MCP ?? "legacy";
const log = process.env.FAKE_MCP_LOG;
if (mode === "crash") {
  process.exit(3);
}
const instructions = "Use alpha first.";
const capabilities = { tools: {} };
const pages = {
  "": {
    tools: [
      { name: "alpha", description: "First", inputSchema: { type: "object" } },
    ],
    nextCursor: "p2",
  },
  p2: {
    tools: [
      { name: "beta", description: "Second", inputSchema: { type: "object" } },
    ],
    ...(mode === "loop" ? { nextCursor: "p2" } : {}),
  },
};
let ready = mode === "modern";
const send = (message) =>
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

process.stdout.write("starting up, not JSON\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (log) {
    appendFileSync(log, `${method ?? "reply"}\n`);
  }
  if (mode === "mute" || id === undefined || method === undefined) {
    return;
  }
  if (method === "server/discover" && (mode === "modern" || mode === "newer")) {
    const supportedVersions = [mode === "modern" ? "2026-07-28" : "2099-01-01"];
    send({ id, result: { supportedVersions, capabilities, instructions } });
  } else if (method === "initialize" && mode !== "modern") {
    ready = true;
    send({ id: "s1", method: "roots/list" });
    send({
      id,
      result: {
        protocolVersion: params.protocolVersion,
        capabilities,
        instructions,
      },
    });
  } else if (!ready) {
    if (mode === "strict") {
      process.exit(1);
    }
    if (mode !== "silent") {
      send({ id, error: { code: -32_602, message: "not initialized" } });
    }
  } else if (method === "tools/list") {
    if (
      mode === "modern" &&
      !params?._meta?.["io.modelcontextprotocol/protocolVersion"]
    ) {
      send({ id, error: { code: -32_602, message: "no version" } });
    } else {
      send({ id, result: pages[params?.cursor ?? ""] });
    }
  }
});
