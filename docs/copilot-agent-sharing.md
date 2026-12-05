# Copilot Agent Sharing

## Current State

As of agentry 0.9.0, **agent sharing with GitHub Copilot is not implemented**. This page documents the gap, its implications, and the workaround.

## What Works Today

| Target | Skills | Rules | MCP Servers | Agents |
|--------|--------|-------|-------------|--------|
| GitHub Copilot | ✓ Shared | ✓ Shared (via `instructions/` files) | ✓ Shared | ✗ Not implemented |
| OpenCode | Native (reads Claude directly) | ✓ Shared (via `instructions` array) | ✓ Shared | ✓ Shared |

## Where Agents Live

| System | Agent Location |
|--------|----------------|
| Claude Code | `~/.claude/agents/<name>.md` |
| Copilot | `~/.copilot/agents/<name>.md` (not populated by agentry) |
| OpenCode | `<oc>/agents/<name>.md` (populated by agentry sync) |

## Why Agents Are Not Shared with Copilot

1. **Different storage model**: Copilot uses a flat `~/.copilot/agents/` directory with `.md` files, while agentry's sharing engine is designed for Claude's user-level structure.

2. **Missing implementation**: The `copilot-share.ts` module handles skills, rules, and MCP servers, but agent sharing was never completed.

3. **Frontmatter differences**: Claude agents use a different frontmatter structure than what Copilot expects, requiring translation logic similar to OpenCode's `opencode-agents.ts`.

## Workaround

Until agent sharing is implemented, use these alternatives:

### Option 1: Manual Copy

```bash
# Copy a Claude agent to Copilot's agent directory
cp ~/.claude/agents/my-agent.md ~/.copilot/agents/

# Edit the agent for Copilot compatibility
# (adjust frontmatter, tools, model references as needed)
```

### Option 2: Use OpenCode Instead

OpenCode agent sharing is fully functional:

```bash
# This will sync agents to OpenCode
agentry sync

# Or specifically reconcile agents
agentry shelf on <bundle> --global  # also syncs agents to OpenCode
```

### Option 3: Keep Agents in Claude Only

Since OpenCode reads Claude agents directly (native compatibility), you can keep agents in `~/.claude/agents/` and use OpenCode with Claude Code or independently.

## Tracking the Gap

This limitation is tracked in the agentry Labs documentation:

- **docs/copilot-agent-sharing.md** - This file
- **CLI README** - The agent sharing limitation is noted in the "GitHub Copilot" section
- **docs/decisions.md** - Historical context about the one-action-every-agent implementation

## Plans for Future Implementation

The original design in `cli/docs/opencode-support.md` outlines the architecture for agent sharing:

1. Create `copilot-agents.ts` - Translation and sharing logic for Copilot agents
2. Add agent state tracking to `copilot-share.ts`
3. Update `agents-reconcile.ts` to call Copilot's agent share engine
4. Add UI support in TUI and Web interfaces

## Related Documentation

- [OpenCode Support](cli/docs/opencode-support.md) - Detailed OpenCode sharing design
- [Copilot Config Sources](cli/docs/copilot-config-sources.md) - How Copilot loads items
- [Agentry Decisions](docs/decisions.md) - Historical implementation decisions