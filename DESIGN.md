---
name: agentry
description: Context is a payload. See what weighs most and take it off.
colors:
  graphite: "#101317"
  panel: "#1a1f26"
  raised: "#222933"
  hairline: "#262d36"
  control-edge: "#333b45"
  ink: "#eef1f4"
  body: "#d3d9df"
  quiet: "#a8b1bb"
  dim: "#98a2ad"
  mcp-orange: "#ff7a1a"
  loaded-teal: "#46c2a5"
  loaded-teal-ground: "#12322b"
  rules-yellow: "#ffd166"
  agents-blue: "#8ab4ff"
  error: "#ff7b7b"
  error-ground: "#3b1717"
typography:
  headline:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
  body:
    fontFamily: "ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  data:
    fontFamily: "JetBrains Mono, ui-monospace, SF Mono, Menlo, monospace"
    fontSize: "0.875rem"
    fontWeight: 500
rounded:
  sm: "4px"
  md: "6px"
  lg: "10px"
spacing:
  page: "32px"
  page-phone: "16px"
  block: "16px"
components:
  button-primary:
    backgroundColor: "{colors.loaded-teal}"
    textColor: "#08231d"
    rounded: "{rounded.md}"
    height: "44px"
  row-selected:
    backgroundColor: "{colors.panel}"
    height: "56px"
  badge-loaded:
    backgroundColor: "{colors.loaded-teal-ground}"
    textColor: "{colors.loaded-teal}"
---

# Design System: agentry

## Overview

**The Load Sheet.** A session's context is a payload, and the screen is its weight-and-balance sheet: the total, one bar
split by source, then the items, heaviest first. The world lends type, palette, density and the bar. Navigation, tables
and controls stay the standard ones, so the tool is familiar at first use.

The web UI and the terminal UI share the bar, the source colours and the words (`@agentry/core/messages`).

## Colors

- **Sources** each own one colour: orange for MCP, teal for skills, yellow for rules, blue for agents. The bar, its legend
  and every cost bar use it. Neighbouring MCP servers alternate full and 65% strength.
- **State:** teal is loaded, whichever scope it comes from. Amber (the rules yellow) is only partly on: some of a bundle, or
  loaded here only through all projects. Red is errors and removal, never a source.
- **Orange** also underlines the current section. **Teal** also fills the one primary action on a screen.
- Text is at least 4.5:1 on its ground.

## Typography

System UI faces for everything people read; mono only for names, paths, keys and numbers, with tabular figures. Two
sizes carry most screens: 1.5rem for the total and the section heading, 0.875rem for the rest, 0.75rem for sublines.

## Layout

Full width, no cards around content; hairlines and space make the structure. Top bar, load sheet (Setup sections only),
heading with its summary on one line, search and filters, list, and a 22rem details column from 1100px (a sheet below it).
In a desktop window (at least 1100 by 700) only the list scrolls; the top bar, load sheet, filters, column titles and details stay in place. Everything clickable has the hand cursor. The project is always shown by its folder name, never as "this project".

On phones the sections scroll sideways, and lists keep only the switch, the name and the number.

The terminal UI keeps its left rail. The load sheet takes three lines above the list and shows from 28 rows.

## Elevation & Depth

Flat. Panel and raised tones separate surfaces; only dialogs, sheets and toasts float.

## Shapes

6px controls, 4px on the load bar, square cost bars, pill badges and switches.

## Components

- **Load bar:** 28px high, at least 4px per part. Its width change (300ms, ease-out, off with reduced motion) is the only
  authored motion. The legend links each source to its section, and unmeasured MCP servers are always named as missing.
- **Cost cell:** a bar against the heaviest row, then `~N`. Items that are not loaded are drawn at 30%.
- **Switch:** off, on, or amber in the off position (partly on; colour only, the thumb never sits half way), always with the reason in its label and tooltip.
- **Terminal bar:** `█` in the source colour; without colour each source has its own fill (`█ ▓ ▒ ░`, or `# = - .`).

## Do's and Don'ts

- Do put loaded items first and the heaviest on top.
- Do say when a number is missing; a total that hides unmeasured servers is wrong.
- Do pair every colour with a word, a mark or a position.
- Don't use amber for a scope, or a source colour for decoration.
- Don't show the load sheet where nothing loads (Catalog, Doctor, Backups).
- Don't add stat cards or a second total that disagrees with the bar.
