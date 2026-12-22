// An invented stdio MCP server for the README screenshots, so `agentry mcp cost` has something real to measure.
// Usage: node demo-mcp-server.mjs tickets|deploy
import { createInterface } from 'node:readline';

const nouns = { tickets: ['ticket', 'comment', 'label', 'board', 'sprint', 'epic'], deploy: ['release', 'service', 'rollback'] };
const name = process.argv[2] in nouns ? process.argv[2] : 'tickets';
const tools = nouns[name].flatMap((noun) =>
  ['list', 'get', 'create', 'update'].map((verb) => ({
    name: `${verb}_${noun}`,
    description: `${verb} a ${noun} in the Acme workspace. Returns its id, title, state, owner and the time it last changed.`,
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: `The ${noun} id` }, team: { type: 'string' } } },
  }))
);
const instructions = nouns[name]
  .map((noun) => `Before changing a ${noun}, read it first and tell the user what will change. Never delete a ${noun}; archive it instead, and link the ${noun} you replaced.`)
  .join('\n');
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  if (method === 'initialize') {
    send({ id, result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, instructions, serverInfo: { name, version: '1.0.0' } } });
  } else if (method === 'tools/list') {
    send({ id, result: { tools } });
  } else {
    send({ id, error: { code: -32601, message: 'unknown method' } });
  }
});
