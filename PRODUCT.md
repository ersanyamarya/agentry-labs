# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Any developer who uses a coding agent (Claude Code, GitHub Copilot, OpenCode) and installed `agentry`. They open it
from a project folder to see what loads there, what it costs in context tokens and what is broken, then fix it.

## Product Purpose

agentry shows and changes what an agent loads: skills, plugins, MCP servers, hooks, rules and agents, for this project
or all projects. Success is that a person can tell the state of an item at a glance, find what is expensive, and turn it
off safely.

## Positioning

One view over what several agents load on this machine, with measured or estimated token cost, where every change is
previewed or reversible through backups.

## Operating Context

- Two front ends over the same core logic: a terminal UI (`agentry tui`, Ink) and a local web UI (`agentry ui`,
  served on 127.0.0.1 only).
- Sections: Skills, MCP, Hooks, Rules, Agents, Catalog, Doctor, Backups.
- Run from a project folder, alongside the agent and an editor.

## Capabilities and Constraints

- Keyboard driven in both; the same keys mean the same thing.
- Every word comes from `@agentry/core/messages`; glossary (`cli/docs/glossary.md`): your library, bundle, this project, all projects, loaded, added.
- Web: TanStack Start, React, Tailwind, shadcn components (`components/ui/` kept as shipped).
- Terminal: works from narrow widths, and with `NO_COLOR` set.
- The UIs never start an MCP server; cost comes from the last `agentry mcp cost`.
- Secrets are always masked.

## Brand Commitments

The name `agentry` and the logo in `.github/assets/logo.svg`.

## Evidence on Hand

A throwaway demo home (`scripts/image-gen-tools/demo-home.sh`) and README screenshots in `docs/images/`. No user
research, testimonials or usage numbers.

## Product Principles

1. State is readable without reading: loaded, partly loaded and off are never confused.
2. Cost is visible where the decision to keep or drop something is made.
3. Show less: one screen answers one question, detail on demand.
4. Nothing changes without a way back.

## Accessibility & Inclusion

Never rely on colour alone. Text contrast at least 4.5:1. Every action reachable by keyboard.
