// What a session loads before the first prompt, by source: the data behind the load bar in both UIs.
// Estimates, from what `load` already holds; MCP servers count only once `agentry mcp cost` measured them.

export type LoadSource = "mcp" | "skills" | "rules" | "agents";

export interface LoadPart {
  // Set for MCP, where each server is its own part.
  name?: string;
  source: LoadSource;
  tokens: number;
}

export interface ContextLoad {
  // Heaviest first; parts with nothing to show are left out.
  parts: LoadPart[];
  total: number;
  // Active MCP servers with no measurement, so the total is known to be short by their cost.
  unmeasured: number;
}

export interface LoadInput {
  agents: { tokens: number }[];
  rules: { tokens: number }[];
  servers: {
    cost?: { atStart: number };
    // Claude Desktop's own servers never load in a Claude Code session.
    loadsIn: string[];
    name: string;
    state: string;
  }[];
  skills: { state: string; tokens: number | null }[];
}

const sum = (items: { tokens: number | null }[]) =>
  items.reduce((total, item) => total + (item.tokens ?? 0), 0);

export const contextLoad = ({
  agents,
  rules,
  servers,
  skills,
}: LoadInput): ContextLoad => {
  const active = servers.filter(
    (server) => server.state === "active" && server.loadsIn.includes("cli")
  );
  const all: LoadPart[] = [
    ...active.map((server) => ({
      name: server.name,
      source: "mcp" as const,
      tokens: server.cost?.atStart ?? 0,
    })),
    {
      source: "skills",
      tokens: sum(skills.filter((skill) => skill.state === "active")),
    },
    { source: "rules", tokens: sum(rules) },
    { source: "agents", tokens: sum(agents) },
  ];
  const parts = all
    .filter((part) => part.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  return {
    parts,
    total: parts.reduce((total, part) => total + part.tokens, 0),
    unmeasured: active.filter((server) => !server.cost).length,
  };
};
