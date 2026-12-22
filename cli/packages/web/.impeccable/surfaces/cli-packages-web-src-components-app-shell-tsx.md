---
version: 1
slug: "cli-packages-web-src-components-app-shell-tsx"
primary_target: "cli/packages/web/src/components/app-shell.tsx"
related_targets: ["cli/packages/tui/src/app.tsx"]
---

# agentry web UI and TUI

Mode: Operate. Audience: any coding-agent user, in a project folder beside their agent and editor. Job: see what loads,
what it costs and what is broken; turn off what is heavy. Fix: unclear state, buried cost, crowding, generic look.
Keep: keys, core behaviour, shadcn controls, words from core messages.

## Direction contract

THESIS: Context is a payload. The screen shows what weighs most and lets you take it off. It refuses the sidebar plus
stat-card dashboard.
OWN-WORLD: weight-and-balance load sheet. Graphite ground, one colour per load source (orange MCP, teal skills, yellow
rules, blue agents), a full-width load bar, a weight cell on every row, system UI faces, mono for names and numbers.
STORY: total at start, which source is heaviest, which item, switch it off, the bar shrinks.
FIRST VIEWPORT: one top bar (name, sections, scope); under it the total and the full-width segmented bar with a legend
that links to each source; below, the current section's list, heaviest first, switches left, weight right.
FORM: load sheet, candidate 1 on the list (top pick, chosen by the user over the rolled 6). Seed key 5997f189.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
