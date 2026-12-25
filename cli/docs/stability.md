# Stability contract (1.0)


From 1.0.0, a minor or patch release of agentry does not break the items below. A break ships only in a new major
version and is listed in `CHANGELOG.md`. Anything not listed here can change in any release.

## Commands and flags

The commands, subcommands and flags shown by `agentry --help` keep their names and meaning: `status`, `doctor`,
`scan` (with `--depth`, `--only-problems`, `--no-cache`, `--fix`, `--find-skill`, `--remove-skill`, `--global`,
`--no-backup`), `fix` and `fix --undo [--list] [--force]`, `plugin enable|disable|install|uninstall`,
`mcp disable|enable|remove|add|set|cost|list-parked`, `hook list|disable|enable|remove`, `sync [--quiet] [--keep] [--replace]`, `harness [list]|on|off`, `usage [--days]`,
`shelf list|status|on|off|shelve|unshelve|promote|demote|remove`, `backups list|restore|delete|prune`,
`catalog refresh|list|add|update|remove`, `agents list`, `rules list|remove`, `tui`, `ui [--port] [--no-open]`,
`help`, `--help` and `--version`. The shared flags `--json`, `--dry-run`, `--yes` (`-y`), `--scope`, `--project`,
`--group`, `--kind`, `--older-than` and `--all` keep the meaning the help gives them. New commands and flags can be
added. A write command never writes on `--dry-run`. A command that asks before it writes (for example `fix`,
`plugin`, `mcp`, `hook`, `catalog update` and `sync`) only previews without a terminal unless `--yes` is given.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Done, previewed, declined at the prompt, or nothing to do. `doctor` and `scan` found no error-severity finding. |
| `1` | Something failed: a write or its check failed, or `doctor` or `scan` found at least one error-severity finding. |
| `2` | agentry did not run the command: unknown command or flag, a bad flag combination, or a path or root that is not a folder (`status`, `doctor`, `scan`). |

A path that is not a folder exits `2` for `status`, `doctor` and `scan` alike. Scripts can treat any non-zero code as "did not succeed" and use `2` to tell bad input apart.

## JSON output

These commands print one JSON document on stdout with `--json`, and nothing else on stdout:

| Command | Top-level fields |
|---|---|
| `status [path] --json` | `version`, `project` (`cwd`, `root`, `repoKey`, `trusted`), `skills` (`items`, `skipped`), `mcp` (`servers`), `hooks` (`items`, `disableAllHooks`), `plugins` (`items`, `marketplaces`), `tokens` (`measured`, `unit`, `notMeasured`), `agents` (`[{ name, differ }]`), `copilot` (object or `null`), `errors` (`[{ source, message }]`) |
| `doctor [path] --json` | `version`, `project` (`cwd`, `root`), `findings` (`[{ id, severity, message, file, line?, fix? }]`), `summary` (`error`, `warning`, `info` counts), `errors` |
| `scan [roots...] --json` | `version`, `roots`, `depth`, `cache` (`enabled`, `hits`, `misses`), `global` (`counts`, `tokens`, `findings`, `summary`, `errors`), `repos` (`[{ path, root, kind, counts, tokens, findings, summary, errors }]`), `totals` (`repos` plus the `summary` counts) |
| `sync --dry-run --json` or `sync --yes --json` | `version`, `dryRun`, `ok`, `exitCode`, `targets` (`[{ target, items: [{ kind, name, drift?, action }], output, errors }]`) |
| `shelf status --json` | `version`, `shelf` (the library folder), `groups` (`[{ name, state }]`), `project` and `global` (each `{ base, links, broken }`) |

Inside `status`, the item fields that stay are: skills `name`, `scope`, `state`, `source`, `tokens`; MCP servers
`name`, `scope`, `state`, `source`, `transport`; hooks `id`, `event`, `matcher`, `scope`, `state`, `source`; plugins
`id`, `name`, `state`. When `copilot` is an object it keeps `present`, `signedIn`, `trusted` and `shared` (`skills`,
`agents`, `rules`, `mcp` name lists).

The rules for these five documents:

- Every one carries `version: 1`. Check it before reading the rest.
- New fields can be added in any release. Readers must ignore fields they do not know.
- Removing or renaming a field listed above, or changing its type, bumps `version` to `2` and ships in a new major
  release.
- Enum-like values can gain new members in a minor release: severities, `state` values, `scope` values, sync
  `action`s (`share`, `unshare`, `refresh`, `leave`, `skipped`, `failed` today) and `kind`s. Treat an unknown value as
  "other". Doctor finding `id`s can be added or retired in a minor release.
- Not covered: message and `fix` text, the `state` text in `shelf status` groups (for example `on (this project)`),
  token numbers, ordering of list items, and fields not listed above. `null` means "not measured" for `tokens`. An MCP server
  measured with `mcp cost` has its at-start number there, plus a `cost` object. The JSON of `mcp cost` has no
  guarantee yet.
- Secrets in `env` and `headers` stay masked in every JSON output.

The JSON of `hook list`, `backups list`, `catalog list`, `agents list`, `harness`, `usage`, `rules list` and `scan --find-skill` has no
`version` field and is not covered in 1.0. `cli/src/test/json-contract.test.ts` snapshots the shape (keys and value
types) of the five covered documents, so an accidental change fails CI.

## The skill library and bundles

- Library layout: `<config>/skill-shelf/<bundle>/<skill>/SKILL.md`, and a bundle's agents in
  `<config>/skill-shelf/<bundle>/agents/<name>.md`. `<config>` is `CLAUDE_CONFIG_DIR`, else `~/.claude`.
- `shelf on` makes symlinks: `.claude/skills/<skill>` and `.claude/agents/<name>.md` in the git root of this project,
  or in `<config>` with `--global`. Project links are listed in `.git/info/exclude`, never in `.gitignore`. `shelf
  off` removes only links that point into your library.
- `bundles.tsv` at the repo root: one `<bundle><TAB><path>` line per component; lines starting with `#` and blank
  lines are ignored. `<path>` is `skills/<name>`, `agents/<name>.agent.md`, `rules/<name>.md` or
  `claude-md-files/<name>.md`. The bundles are `general`, `misc`, `web`, `flutter`, `flutter-assets`, `mongodb`, `video`, `linkedin` and `rust`.
  New bundles can be added; a bundle is not renamed or removed in a minor release. `scripts/check-bundles.mjs` checks
  the file and `agentry catalog` reads it to pick a skill's bundle.

## What setup's `config` part does to `settings.json`

`scripts/apply-global.mjs` (run by `setup.sh install`, part `config`) merges `global/settings.fragment.json` into
`<config>/settings.json`, and `global/mcp.json` into `~/.claude.json` (`<config>/.claude.json` with
`CLAUDE_CONFIG_DIR`):

- `hooks`: a fragment entry is appended to its event only when one of its commands is not already in that event. User
  hooks are never changed or reordered. A hook command an earlier setup added (recorded in the install manifest) that
  the fragment no longer has is taken out, so a hook the repo changed replaces the old one instead of running beside
  it.
- `env`, `enabledPlugins`, `extraKnownMarketplaces`: each key is added when the user has no key of that name.
- `statusLine`, `subagentStatusLine`, `attribution`: set when the user has none.
- MCP servers: added when the name is missing.
- Upgrades: a settings key or MCP server whose value differs from the repo is replaced with the repo value only while
  it still equals a value the install manifest recorded for it, which means setup wrote it and nobody edited it since.
  Any other value is the user's: it is left as it is and reported (`changed since install; kept`, or `differs …; left
  as is` when setup never recorded one). Manifests from 0.9 and older record no MCP values, so those servers stay
  add-only; a server setup added that still equals the repo gets its value recorded on the next run.
- It never deletes or overwrites a user key or a value the user edited. Before it writes `settings.json` or
  `.claude.json`, it copies the old file to `<file>.bak-<time>`. A second run with nothing missing or outdated prints
  `Nothing to add.` and changes no byte.
- Copied files (`<config>/helpers/*`, `<config>/hooks/*.mjs`, `<config>/rules/*.md`) are setup's own. A changed copy is
  replaced with the repo version after a `.bak-<time>` copy is kept next to it.
- Setup records what it added in `<config>/agentry/install-manifest.json`. `setup.sh uninstall` removes only those
  entries, and only while they still equal what was installed: a recorded hook still present, a settings key whose
  value is unchanged, an MCP server still equal to `global/mcp.json` or to a value it recorded, a copied file whose
  sha256 is unchanged. Anything
  edited since is kept and reported. The changed files are backed up to `<config>/backups/agentry-setup/<time>/` first.

## Not covered

The terminal UI (`agentry tui`: keys, layout, words), the web UI (`agentry ui`: layout, the rpc between page and
server), human-readable output of every command (wording, columns, colours), the scan cache under
`<config>/cache/agentry`, the files agentry keeps under `<config>/agentry/` (parked servers and hooks, share stores),
the backup folder layout, and the internal packages `@agentry/core`, `@agentry/tui` and `@agentry/web`.
