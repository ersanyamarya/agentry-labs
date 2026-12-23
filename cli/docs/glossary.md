# Words agentry uses

One word per idea, in the web UI, the terminal UI and the command output. The text lives in
`packages/core/src/messages/en.ts`; its `terms` block holds the words below.

| Word | Means | Not |
| --- | --- | --- |
| **catalog** | The published agentry-labs repo you copy items from | library, store |
| **add** | Copy an item from the catalog to this machine | install |
| **your library** | Skills kept on this machine (`~/.claude/skill-shelf`), not loaded until you switch them on. Never published | the library, shelf |
| **bundle** | A named group of skills | group |
| **loaded / not loaded** | Whether a session sees a skill | on, enabled, active |
| **on / off** | MCP servers, hooks and plugins | enabled, disabled, parked |
| **all projects / the project's name** | Where something applies. Both UIs show the folder's name (`withProject`); the text in `en.ts` and the command output say "this project" | global, user scope |
| **remove** | Take it away and keep a copy in Backups | delete |
| **delete** | Take it away and keep no copy | remove |
| **install / uninstall** | Claude Code plugins only | add |
| **no use found** | No call in the logs of the period shown. It does not prove that nobody needs the item | unused |
| **coding agent** | A program such as Codex or Cursor, in the UIs. The command and the code say `harness`, because "agents" there are subagent files | harness (in UI text), tool |

Commands, flags and JSON fields keep their names, because scripts use them: `shelf`, `shelve`, `--global`, `--group`,
`mcp enable`, `list-parked`.

Writing rules:

- A button says what happens, not where a file goes: "Unload and keep in your library".
- Say how to undo with what the reader has in front of them: Doctor's "Undo last fix" in the web UI, `agentry fix --undo` in
  the terminal.
- Count properly: "1 skill", "2 skills" (`howMany`).
