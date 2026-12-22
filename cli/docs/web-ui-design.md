# Web UI design

Design source: https://claude.ai/artifact/8vveH6tfBvzc3xQWgWoEMq (private canvas: Skills, Doctor, Catalog, TUI, Sidebar artboards). This file is the copy to build from.

## Decisions

- **Local only.** `agentry ui` starts a server on `127.0.0.1`, prints the URL and opens the browser. No hosted version.
- **Same logic as the TUI.** The web server calls `@agentry/core` (today's `src/lib`). Web and TUI never import each other.
- **Load Sheet redesign (2026-12-22).** Context is a payload: both UIs open with the total and a bar split by source, and lists run heaviest first. The look, tokens and components are in [`DESIGN.md`](../../DESIGN.md); it replaces the first zinc and green design.
- **Top bar on the web, rail in the TUI.** Eight sections in three groups, in both:
  - Setup: Skills, MCP, Hooks, Rules, Agents
  - Discover: Catalog
  - Health: Doctor, Backups
- **Scope switcher** in the top bar, on Skills: All projects (`~/.claude`) or the project, by its name.
- **Only the list scrolls** in a desktop window (the `app` variant in `globals.css`, 1100 by 700 and up). Every clickable control has the hand cursor.
- **Same keys everywhere.** `space` load or unload, `e` open in editor, `m` move, `*` mark, `x` remove, `X` delete, `/` search, `?` help, `q` quit (TUI), `tab` moves focus between sidebar and list. On the web they show as `kbd` chips on the buttons and work as shortcuts.
- **Stack.** TanStack Start (Router + Query), React, Tailwind, shadcn components, oRPC contract between UI and server, Vitest + Testing Library, Biome/Ultracite. Mirrors `gentlemans-stack/apps/todo-ui`.

## Layout

- **No containers, full width (decided 2026-11-12).** Content sits flat on the page background and uses the whole width next to the sidebar: no `max-width`, no bordered or filled cards around tables, lists, findings or the catalog. Structure comes from spacing and hairline dividers (`border-t` in `#1f1f23`), not boxes. The `card` token is for floating surfaces only (dialogs, sheets, popovers). Where this section below says "card", read "flat block". Padding is comfortable: 32px sides, 16px between blocks, rows at least 56px high; 16px sides on phones.
- **Shell:** the top bar (name, version, folder, sections with counts, problems, scope, `?`), then the load sheet on the Setup sections, then the section. Under 1280px the sections get their own row, which scrolls sideways on phones. The current section has `aria-current="page"` and an orange underline.
- **Load sheet:** `components/load-bar.tsx` over core's `contextLoad`. The legend links each source to its section. A placeholder of the same height shows while loading, so the list does not jump.
- **List screens** (Skills, MCP, Hooks, Rules, Backups, Agents): title + summary line, "Add" button, search input (`/`) + segmented filter, table (switch, name with its bundle or command, status, cost bar), loaded rows first and heaviest on top, with sortable column headers (click to sort ascending, again for descending, again to return to the screen's own order) and a key hint line below, and a details panel on the right (name, scope badge, description, path, scope segmented control, Move / Remove with key chips). The panel is a Sheet below 1100px.
- **Doctor:** one line of counts, then one block per finding: severity badge, title, area, explanation, the command that fixes it in a code box, and a primary "Fix it" button. Passing checks collapse into one row.
- **Catalog:** search + bundle filter (All, then one per bundle), responsive card grid (`minmax(280px, 1fr)`), each card: name, bundle badge, description, Add / Added.
- **TUI:** 22-column left rail (16 columns from 70 wide, hidden below) with the same sections and counts; the load sheet in block characters and the list on the right with `●` loaded or on, `◐` partial, `○` not loaded or off; the selected row's details; and a keys bar at the bottom.

## Server and security

- Bind `127.0.0.1` only. Pick a free port; `--port` overrides.
- A random token is generated on launch, put in the opened URL, exchanged for an HttpOnly SameSite=Strict cookie, and required on every call.
- Reject requests whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>`, and mutating requests whose `Origin` differs (blocks DNS rebinding and cross-site writes).
- Every write goes through the same backup-first functions the TUI uses (`src/lib/backups.ts`), so Undo works the same.

## Packaging

npm workspaces under `cli/`: `packages/core`, `packages/tui`, `packages/web`, and the existing CLI. One published package: `@ersanyamarya/agentry-cli` ships the built web app, and `agentry ui` serves it. Import boundaries are checked in CI: `core` imports no UI; `tui` and `web` import `core` only.
