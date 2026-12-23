# Terminal UI and web UI

## agentry tui

`agentry tui` is a keyboard-driven view of the project you run it in: what loads, what it costs, what is wrong.

Start it from the project folder with `agentry tui`, or type a bare `agentry` in a terminal. It needs a terminal: without one it prints a message and exits `2`. The `p` picker switches to another repo (current repo, recent repos, then repos under the scan roots).

- **Sidebar:** a left rail with three sections: Setup (Skills, MCP, Hooks, Rules, Agents), Discover (Catalog) and Health (Doctor, Backups), each with its count. The rail also names the project (the folder the UI works in) and shows the problems found. It is 22 columns wide from 90 columns, 16 from 70, and below that a one-line section header replaces it. `tab` moves the keys between the rail and the list: on the rail, `↑`/`↓` pick a section and `enter` goes back to the list. A details pane beside the list shows the selected row; the footer lists only the keys that work on the selected row, then `tab sidebar` and `? help` on the right; every other key is in help.
- **Load sheet:** above the list, one bar of what a session holds before the first prompt, split by source and heaviest first: each measured MCP server, then skills, rules and agents, with the total and a legend (`+2 more` when it does not all fit). MCP servers with no `agentry mcp cost` result are counted as "not measured". It shows from 28 rows; a shorter terminal keeps the rows for the list and shows the skills tokens in the rail instead. Without colour each source has its own fill character.
- **Copying:** on any preview or result, `c` copies its text (refusals and errors included) to the system clipboard (`pbcopy`, `clip`, `wl-copy` or `xclip`; otherwise the terminal's OSC 52 escape).
- **Changes it can make** (all except loading and unloading a skill are previewed first and wait for `y`):
  - **Skills, loading:** each Skills row has two state columns, one with the project's name and **All projects**, each `● loaded`, `○ not loaded` or `◐ partial`. `space` loads or unloads the selected skill for this project, `g` for all projects. Same as `agentry shelf on|off [--global]`.
  - **Skills, moving:** `m` opens a short menu for the row: All projects (`~/.claude/skills`), This project only, or "Unload and keep in your library". The last one asks for a bundle (`↑/↓` and `enter`, or `n` to type a new name); the skill then sits there, not loaded, until `space`. `y` runs the move; both refuse to overwrite and refuse a skill that is still linked. Same as `agentry shelf shelve|unshelve|promote|demote`. The retired `s`, `a` and `u` keys show a notice that names `m`.
  - **Plugins:** `space` on a `plugin:*` row (Skills tab) previews the `enabledPlugins` edit as a diff; `y` writes it with a backup. Same as `agentry plugin enable|disable`, and `agentry fix --undo` restores it. It applies to new sessions only. Installing and uninstalling plugins is a CLI command (`agentry plugin install|uninstall`), not a TUI key.
  - **Doctor:** `enter` previews a fix as a diff. `y` applies it through the same engine as the CLI, with a backup first. `u` previews undoing the last fix set, and `y` restores it. Below the findings, **Coding agents** lists the ones found on this machine and how much of your Claude setup each one gets (same as `agentry harness`). `enter` on one of them (web: **Turn on**) previews giving it your skills, instructions and MCP servers, or taking them back.
  - **MCP:** `space` on a server for all projects previews turning it off (its config is saved, then `claude mcp remove --scope user` runs, with a backup of `~/.claude.json`); turned-off servers stay in the list as `○ off`, and `space` turns them on again with `claude mcp add-json`. Same as `agentry mcp disable|enable <name>`, `agentry mcp list-parked`. The saved configs live in `~/.claude/agentry/parked-mcp.json` (mode 0600), with their secrets, exactly as exposed as `~/.claude.json`. Plugin, project `.mcp.json` and desktop servers say who manages them instead.
  - **MCP, cost:** the Cost column is what a server adds at session start, from the last `agentry mcp cost`; the details show the number if all its tools loaded upfront, the date, and whether the config changed since. `-` means never measured. The UI never starts a server to measure it.
  - **Used** (Skills and MCP)**:** `12x 3d` is 12 uses, the last one 3 days ago; `0x` means no use was found, and `-` that the item is not loaded here or the logs were not read yet. The details name the period and the agents it covers (see [What you really use](commands.md#what-you-really-use)). The lists show at once and the numbers refresh in the background. A narrow terminal drops the column to keep the names readable.
  - **MCP, add and edit:** `a` opens an add form (name, command or url, env or headers, all projects or this project) ending in a masked preview; `y` runs `claude mcp add-json` (all projects) or edits `.mcp.json` (this project). Typed env and header values show as `****`. `s` on a server for all projects edits its env (`KEY=VALUE` sets, `-KEY` removes) and args (replaces them), as a text edit of `~/.claude.json`. Same as `agentry mcp add|set`; the form splits on spaces, so arguments with spaces need the CLI.
  - **Hooks:** `space` on a hook from user, project or local settings previews turning it off: the entry moves out of the settings file into `~/.claude/agentry/parked-hooks.json` (mode 0600, raw command, so as sensitive as the settings file) and shows as `○ off`; `space` again puts it back in the same event and matcher group. `x` deletes it. Plugin hooks say the plugin manages them. Backed up, undo with `agentry fix --undo`; same as `agentry hook disable|enable|remove <id>` (ids come from `agentry hook list`: a hash of event, matcher and command).
  - **Skills, removing:** `x` on a skill in your library, an all-projects skill folder or a this-project-only skill folder (`agentry shelf remove <skill> --project` on the CLI) previews the delete, saying whether a copy is kept; `y` copies the folder to `~/.claude/backups/agentry/removed/<time>/` and removes it (same as `agentry shelf remove`). `X` does the same but keeps no copy (`--no-backup`). It refuses while the skill is linked into a project.
  - **Backups:** the tab lists the fix sets, removed-skill copies and updated copies with size and age. `u` previews moving a removed skill or an updated copy back (it never overwrites), `X` previews deleting the selected backup, `d` previews deleting every backup 30 or more days old; `y` applies, `c` copies the preview. Pressing `x` shows a notice to use `X`. Same as `agentry backups restore|delete|prune`. Deleting a fix set that is not undone yet ends `agentry fix --undo` for it, and the preview says so.
  - **Catalog:** `f` fetches the agentry-labs repo (a shallow git clone under `~/.claude/cache/agentry/catalog`; the only network use), then the tab lists its skills by bundle, then agents, rules, CLAUDE.md files and MCP servers, with where each is added. `a` previews and `y` adds the selected item: a skill into your library under its bundle (not loaded; load it from the Skills tab), a rule into `~/.claude/rules`, a CLAUDE.md file as the project's `CLAUDE.md` (refused when it has one), or an agent or MCP server after a scope pick (all projects or this project); an MCP server goes through the MCP add path (masked preview, backup, undo). `outdated` marks an added skill, agent, rule or CLAUDE.md file whose files differ from the cached clone, and an MCP server whose catalog entry differs from yours; `u` previews each file it would overwrite or add (files only in your copy are kept) and `y` replaces them after saving the current copy under `~/.claude/backups/agentry/updated/`. Without a local edit you cannot tell an upstream change from your own edit, so the preview says every overwritten file loses local changes. `x` removes an added skill, agent or rule (a copy goes to the backups). `i` and `o` show a notice to use `a`. Same as `agentry catalog`.
  - **Agents:** the subagents Claude Code can start, from `~/.claude/agents` and the project's `.claude/agents`, with model, tools and the cost of their name and description. Read-only: `e` opens the file; add or remove agents from the Catalog tab. Agents that plugins ship are not listed yet.
  - **Rules:** the CLAUDE.md and rule files Claude Code loads every session: `~/.claude/CLAUDE.md`, `~/.claude/rules/**/*.md`, the project's `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` and `.claude/rules/**/*.md`, with the token cost of the whole file. `e` opens one; `x` previews removing it (a copy goes to the backups, so the Backups tab restores it) and `y` confirms; `X` keeps no copy. Same as `agentry rules`.
- **Rows that cannot be toggled** say why in the status line and the details: all-projects skills ("press m to move it"), project skills ("files live in the repo") and symlinked or broken skills.
- **Hooks** list what loads and its source file, with secrets masked. `e` opens a source file in `$EDITOR`.

State is one mark per row: `●` loaded or on (active green), `○` not loaded or off (disabled gray, the whole row dim), `◐` partial yellow. The word is in the details pane. Colour is off when `NO_COLOR` is set; then the mark stays, a `STATE` column adds the word, the active section keeps its `>` marker and Doctor reads `2 err`, so nothing depends on colour. Token cost is dim under 100, yellow under 500, red from 500; the active section is cyan and bold, and Doctor's count is red when it holds errors; kind glyphs (`✦ ⇄ ⚑ ⬡`, or Nerd Font ones with `AGENTRY_ICONS=nerd`) appear only on Doctor and Catalog rows, where kinds mix, never in the sidebar; scope tags `all projects` cyan, `this project` magenta, `plugin` blue, `library` yellow; Doctor `✖` error red, `▲` warning yellow, `ℹ` info blue; the selected row is inverse with a `>`.

Shared by every tab:

| Key | Action |
|---|---|
| tab | move focus between the sidebar and the list |
| ← / →, 1-9 | switch section (1-9 follow the sidebar order) |
| ↑ / ↓ | move between rows |
| / | search the rows (enter keeps it, esc clears it) |
| o | sort the rows (name, then cost, then use where the tab has them; again reverses, then restores the tab's order) |
| * | mark or unmark the row; the next key applies to all marked rows (one preview, one y) |
| esc | clear the search, or the marks |
| e | open the selected row's file in $EDITOR |
| y / n | apply or cancel a previewed change; c copies the preview |
| r | refresh |
| p | switch project |
| ? | this tab's keys, then the shared keys |
| q | quit |

Per tab (the footer shows the keys that apply to the selected row):

| Tab | Keys |
|---|---|
| Skills | `space` load or unload here · `g` load or unload for all projects · `m` move (all projects, this project only, or your library) · `x` remove (copy kept) · `X` delete (no copy) · `enter` expand a bundle, show details |
| MCP | `a` add a server (all projects or this project) · `space` turn off (saved) or on again · `s` edit env and args of a server for all projects · `x` remove (undo: `agentry fix --undo`) |
| Hooks | `space` turn off (saved) or on again · `x` remove (undo: `agentry fix --undo`) |
| Rules | `e` open · `x` remove the file (copy kept) · `X` delete (no copy) |
| Agents | `e` open the file (read only) |
| Catalog | `f` fetch the catalog · `a` add (agents and MCP servers ask all projects or this project) · `u` update an outdated item · `x` remove an added item (copy kept) · `X` delete (no copy) |
| Doctor | `enter` preview a fix · `u` undo the last fix set |
| Backups | `u` restore a removed skill or updated copy · `X` delete a backup (no copy kept) · `d` delete backups 30+ days old |

Retired keys (`s`, `a`, `u` on Skills; `i` on Catalog; `x` on Backups) show a one-line notice that names the new key.

There are no Copilot or OpenCode keys or columns. Every change a key makes (load or unload a skill, add or remove an MCP server, agent or rule) also updates Copilot and OpenCode when their folders exist; the preview lists those lines ("Copilot: link skill x"). The sidebar has one line per present agent: "Copilot: in sync", or "OpenCode: 2 differ" when `agentry sync` has work to do.

Press `?` to see the current tab's keys, then the shared keys. The web UI uses the same letters on Skills (`space`, `g`, `m`, `*`, `esc`, `x`, `X`), `e` for the file, and `u` on Doctor. Layout: from 110 columns of list (132 with the sidebar) the details sit in a box beside the list; below that they go under the list so the list keeps the whole width and its Project/Global badges are never cut (a long name is shortened with `…` in the middle instead). A long project name is cut in the middle to fit, a list taller than its box ends in `↓ N more`, and the footer is one line that drops `tab sidebar`, then trailing row keys, before it drops `? help`. `/` filters the rows of any tab; `*` marks rows (counted under the list) so one key (`space`, `g`, `x`, `X` or `u`) previews and applies to all of them at once. Skills lists the heaviest first in each section, and when a long list scrolls the column titles stay on its first line. The last Skills row, Skills total, breaks the description tokens down into all projects, this project and plugins. Sketch below shows the Skills section at about 122 columns, hand-updated to the current labels (not a capture), with two bundles marked (colours are lost in text; not an image), with the home folder shown as `~`:

![agentry tui: the rail, the load bar, your library with a bundle open, and the details of the selected skill](../../docs/images/tui.png)

## agentry ui

`agentry ui` serves a local web UI for the same things the terminal UI does: Skills, MCP, Hooks, Rules, Agents, Catalog, Doctor and Backups, with the sections in a top bar and the load sheet above every list. Run it from the project folder:

```bash
agentry ui                       # picks a free port, prints a URL with a one-time token, opens your browser
agentry ui --no-open --port 4200 # print the URL only, on a port you choose
```

**The project** is the folder you ran `agentry ui` in. Its name is in the top bar (hover for the full path), and wherever a skill, server, hook or rule belongs to that folder only: "Loaded in acme-api", not "this project". The terminal UI does the same. To see another project, start `agentry ui` in its folder.

In a desktop window (at least 1100 by 700) only the list scrolls: the top bar, load sheet, search, filters, column titles and details stay in place. A smaller window scrolls the whole page.

Lists show loaded items first, heaviest on top, with a cost bar on every row; click a header to sort another way. Skills and MCP servers have a Used column: how often, and when last. On Skills, each bundle has a chip with a switch. When only some of its skills load, or they load only because they are on for all projects, the switch stays in the off position but turns amber, and the count reads `2/8`; hover for the details. Switching it on loads the whole bundle. A single skill's switch looks the same in This project when the skill loads only because it is on for all projects.

**Open in editor** (`e`) in the details of a skill, server, hook, rule or agent opens its file on this machine: in `$VISUAL` or `$EDITOR` when that editor has its own window (`code -w` works), else in the system's default text editor. Only files agentry lists can be opened.

It is a local tool and stays one. The server listens on `127.0.0.1` only. The printed URL carries a random token that is swapped for an `HttpOnly`, `SameSite=Strict` cookie on the first visit (and removed from the address bar); every other request needs that cookie, a wrong `Host` is refused, and a write from another origin is refused. Stop it with Ctrl-C.

Every change goes through the same backup-first functions as the terminal UI. A change that has a preview shows it first and writes nothing until you press Apply (`y`; `n` cancels). Removals keep a copy that Backups can restore. Secrets in MCP servers and hook commands are masked before they reach the browser. The keys match the terminal UI: `↑ ↓` move, `space` loads or unloads the selected skill for this project, `g` for all projects, `m` move, `*` mark, `esc` clears the marks, `x` remove, `X` delete, `/` search, `?` help. Doctor, and the top bar of a wide window, show each agent that is present ("Copilot: in sync", "OpenCode: 2 differ"; `agentry sync` fixes the differing ones), and every preview includes the Copilot and OpenCode lines for the same change.
