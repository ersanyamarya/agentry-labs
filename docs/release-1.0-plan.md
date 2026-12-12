# agentry 1.0.0 release readiness

Gets agentry and its installer from "0.9.0 on npm, no tags, install from `main`" to a tagged, documented 1.0.0. After
all phases, every release has a tag, a changelog entry and a repeatable publish step. `setup.sh` can install a pinned
version. The 1.0 stability contract is written down and covered by snapshot tests, and the known gaps are either fixed
or documented correctly. CI runs on Linux and macOS (bash 3.2 included). Upgrade, uninstall and clean-machine install
are tested, and a release candidate has run on the user's own machines.

## How to use this plan

- One phase per coordinator session, in order. Tick a task's box (`[ ]` → `[x]`) in the commit that finishes it.
- Branching: one branch, `release-1.0-readiness`, for the whole plan. Phases 0 to 4 and the rc part of phase 5
  commit there. When phase 5's rc checks pass, ask the user, then squash-merge into `main` as one commit and tag
  `v1.0.0` on that squash commit. Never push, tag or publish unless the user asks for that step.
- **Model column:** `claude-agent/haiku` mechanical, `claude-agent/sonnet` normal implementation, `claude-agent/opus`
  only for:
  - Phase 1, contract spec: every later phase (snapshot tests, migration note, rc checks) builds on it, and a wrong
    promise in a 1.0 contract is costly to take back once published.
  - Phase 4, upgrade-over-old-install test: it checks the code that edits `~/.claude`, `~/.copilot` and
    `~/.config/opencode`. A missed case here means corrupted user files after the upgrade, and that is hard to catch
    in review.
- **Roster:** `SMALL` = `claude-agent/haiku`, `MID` = `claude-agent/sonnet`, `LARGE` = `claude-agent/opus`.
- **The coordinator runs on `claude-agent/sonnet` and never switches model** (the prompt cache is per model).
  `claude-agent/sonnet` rows run inline.
- **`claude-agent/haiku` and `claude-agent/opus` rows run as subagents** when the harness can choose a subagent
  model; otherwise run them inline. The brief must stand alone: the task row, its files, the phase's "Done when" check
  and, for `claude-agent/opus`, its reason. The coordinator reviews the diff, runs the test command (below), then ticks
  the box.
- Test command (all of it before ticking a phase): `node scripts/check-bundles.mjs && node --test scripts/test/*.mjs`,
  `node skills/skill-architect/scripts/validate.mjs skills/*/`, `bash scripts/test/setup.test.sh` and
  `/bin/bash scripts/test/setup.test.sh`, `sh scripts/test/trail-autobuild.test.sh`,
  `sh scripts/test/agentry-sync.test.sh`, and `cd cli && npm run check && npm run typecheck && npm test` (about 65 s).
- **Batch:** consecutive `claude-agent/haiku` rows on nearby files go to one subagent; a lone one-file
  `claude-agent/haiku` row runs inline. Subagents on the same files run one after another.
- A task runs in its own session (the harness's new-session command with the tier's model) only if the user wants to
  steer it.
- Ask before going beyond a phase's tasks. Log decisions and surprises in "Decisions log".

## Ground rules

- Runtime: Node 22+ for the CLI (`cli/package.json` `engines`), Node 26 in the scripts CI job. The CLI is strict
  TypeScript (ESM, `.js` specifiers), bundled by esbuild. Scripts are `.mjs` and POSIX `sh`/bash that must run under
  macOS bash 3.2.
- Layout: one published package, `@ersanyamarya/agentry-cli` (`cli/`, 0.9.0 on npm). `cli/packages/{core,tui,web}`
  are workspaces with `private: true` that get bundled into `dist/bin`. The changelog is `cli/CHANGELOG.md` (already in
  the package `files`). The installer is `scripts/setup.sh` with `scripts/utils.sh`, `scripts/apply-global.mjs` and
  `scripts/setup-manifest.mjs`. CI is in `.github/workflows/cli.yml` and `scripts.yml`, both on `ubuntu-latest` only.
- Testing: vitest projects `cli`, `core`, `tui`, `web` (`cli/vitest.config.ts`; the web package uses jsdom with
  `packages/web/src/test/setup.ts`). The CLI spawn tests use `src/test/helpers/fixture.ts` with temp `AGENTRY_HOME` and
  `CLAUDE_CONFIG_DIR`. `scripts/test/setup.test.sh` runs setup against a temp `HOME` with the fakes in
  `scripts/test/fakes/` (npm, mise, git, claude, copilot, node). It already has an `old_install` helper that records a
  0.8 manifest (around line 614). Tests never touch the real home.
- Safety: tags, `npm publish`, pushes and the rc installs on the user's machines are outward-facing. Ask before each
  one. Writes to user files go through the existing backup and manifest paths. Never print secrets (`mask.ts`).
- Docs: follow the "Keeping the docs current" table in `CLAUDE.md`. The only new file under `docs/` is this plan. The
  contract and the release steps go into `cli/README.md`, the migration note into `cli/CHANGELOG.md` and `README.md`.
- Facts to verify before coding: the `--json` shapes come from `packages/core/src/status.ts` (`version: 1`, line 64),
  `doctor.ts` (`DoctorReport`, line 32) and `scan.ts` (line 76). Copilot agent sharing is in
  `packages/core/src/copilot-share.ts` (commit 50d67b0). OpenCode skill discovery is described in
  `cli/docs/opencode-support.md` (skills are `native`, read from `~/.claude/skills`) but was never checked against the
  binary. Check the GitHub Actions `macos-latest` image and `npm publish --provenance` with Context7 before writing
  those workflow steps.

## Phase 0: Tags, release step and pinned install

**Value:** 0.9.0 has a tag, a release can be published with one repeatable step, and a user can install a fixed
version with setup instead of whatever `main` holds.
**Done when:** `git tag -l` lists `v0.9.0` on `b782e44` (after the user approves). `.github/workflows/release.yml`
passes `actionlint`. `bash scripts/setup.sh install --ref v0.9.0 --dry-run --yes` prints a clone of `v0.9.0` and
`@ersanyamarya/agentry-cli@0.9.0`. New `setup.test.sh` cases pass under both `bash` and `/bin/bash`.
`cli/README.md` has a "Releasing" section.

| Done | Task | Model |
|---|---|---|
| [x] | Ask the user, then tag `v0.9.0` (annotated) on `b782e44` ("release 0.9.0"). Do not push until asked. Record the tag scheme `v<semver>` in the Decisions log. | claude-agent/haiku |
| [x] | Add `.github/workflows/release.yml`: on a pushed `v*` tag, run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run pack:check` in `cli/`. Check that the tag equals `v` + `cli/package.json` version, then run `npm publish --provenance --access public`, with `--tag next` when the version has a prerelease part. It reads `NPM_TOKEN` from repo secrets. | claude-agent/sonnet |
| [x] | `scripts/setup.sh`: add `--ref <tag>` (and `AGENTRY_LABS_REF`). It sets the `git clone --depth 1 --branch <ref>`, the `UTILS_URL` and `SETUP_URL` ref, and installs agentry at the ref's version (`v1.2.3` → `@1.2.3`) instead of `@latest` in both the mise and npm paths (`pkg_of` callers near lines 266 and 272). trail and context-mode stay `@latest`. It refuses a ref that is not `v<semver>` or `main`. Update the help text. | claude-agent/sonnet |
| [x] | `scripts/test/setup.test.sh`: cases for `--ref v0.9.0` (fake git sees `--branch v0.9.0`, fake npm sees `@0.9.0`), a bad ref (usage exit), and no ref (unchanged `@latest`). | claude-agent/haiku |
| [x] | Docs: a "Releasing" section in `cli/README.md` (bump version, changelog entry, tag, push tag, the workflow publishes, prereleases go to `next`). Add the pinned one-liner (`raw.githubusercontent.com/.../v<ver>/scripts/setup.sh` plus `--ref v<ver>`) to `README.md` "Install on any machine" and the commands block in `CLAUDE.md`. | claude-agent/haiku |

## Phase 1: The 1.0 stability contract and JSON snapshots

**Value:** Users and the `agentry` skill know what 1.0 promises not to break, and CI fails when a `--json` shape
changes by accident.
**Done when:** `cli/README.md` has a "Stability contract (1.0)" section covering every item in gap 2.
`cd cli && npx vitest run --project cli json-contract` passes with committed snapshots. Changing a field name in
`status.ts` makes it fail. `node --test scripts/test/*.mjs` includes a fragment-merge contract case.

| Done | Task | Model |
|---|---|---|
| [x] | Write the "Stability contract (1.0)" section in `cli/README.md`. Read the router (`src/bin/agentry.ts`) and each usage string, `status.ts`, `doctor.ts`, `scan.ts`, `sync-command.ts`, `check-bundles.mjs`, `paths.ts` (`shelfDir`), `apply-global.mjs`. Cover: the stable commands and flags; the `--json` shapes of `status`, `doctor`, `scan` (and `sync`, `shelf status`) under `version: 1` (additive fields allowed, a removal or rename bumps `version`); exit codes 0/1/2; the `bundles.tsv` columns and topics; the `~/.claude/skill-shelf/<bundle>/<skill>` layout; how `settings.fragment.json` merges (what gets added, what it never overwrites, how uninstall removes it). List what is not covered (TUI keys, web UI, human-readable output). | claude-agent/opus |
| [x] | Add `cli/src/test/json-contract.test.ts`: spawn `status --json`, `doctor --json`, `scan --json` and `sync --dry-run --json` against a fixed `fixture.ts` home. Normalize temp paths, timestamps and the version, then compare with `toMatchSnapshot()` on the shape (keys and value types), so content churn does not break it. Commit the snapshots. | claude-agent/sonnet |
| [x] | Add a contract case to `scripts/test/apply-global.test.mjs`: the fragment merge keeps user keys and existing hook entries, adds only missing ones, and is idempotent on a second run. Reuse the existing helpers in that file. | claude-agent/haiku |
| [x] | Point the `skills/agentry/SKILL.md` text that reads the JSON at the contract section, and state the `version: 1` check there. Run the skill validator. | claude-agent/haiku |

## Phase 2: Workspace versions and known gaps

**Value:** The docs match what 0.9 and later ship: Copilot agent sharing is documented as working, OpenCode skill
loading has been checked against the real binary, and editing a repo skill has a tested way into the shelf.
**Done when:** `grep -rn "not yet implemented" README.md CLAUDE.md docs/` finds nothing about agents.
`cli/docs/opencode-support.md` records the binary check with the OpenCode version and the date. The repo-skill-to-shelf
steps in `CLAUDE.md` run as written on a temp home. `cli/CLAUDE.md` states the workspace version rule.

| Done | Task | Model |
|---|---|---|
| [x] | Workspace versions: `core`, `tui` and `web` are already `private: true` and only reach users bundled. Keep them at `0.0.0`. Add one line to `cli/CLAUDE.md` "Layout" saying only `cli/package.json` carries the release version. Have `cli/scripts/pack-check.mjs` assert that each `packages/*/package.json` stays `private: true`. | claude-agent/haiku |
| [x] | Copilot agents: read `copilot-share.ts` and its tests to confirm what 50d67b0 shares (link location, frontmatter handling, sync coverage). Then rewrite `docs/copilot-agent-sharing.md` to describe the shipped behaviour, or delete it if `cli/docs/copilot-config-sources.md` already covers it and fix the links. Replace the "Note on agents" in `README.md` and the note in `CLAUDE.md` "Bundles". Add an `Unreleased` line to `cli/CHANGELOG.md`. | claude-agent/sonnet |
| [x] | OpenCode skills: on a temp `HOME` with one skill in `~/.claude/skills` and none in `~/.config/opencode/skills`, run the installed `opencode` binary's skill or debug listing and record whether the skill loads. Write the result into `cli/docs/opencode-support.md`. If it does not load, log it in the Decisions log and stop: changing `native` to a share is a separate, reviewed change. | claude-agent/sonnet |
| [x] | Repo skill edits into the shelf: check that `AGENTRY_CATALOG_REPO=$PWD agentry catalog refresh` followed by `agentry catalog update <skill> --dry-run` picks up a committed edit to `skills/<name>` (the clone is shallow, so uncommitted edits are not seen). Document those steps under "Testing Skills Locally" in `CLAUDE.md`, replacing the manual rsync. If the check fails, log the cause and add the fix as a new row before going on. | claude-agent/sonnet |
| [x] | Extra (coordinator): `agentry status` with a path that is not a folder exited 1 while `doctor` and `scan` exit 2. Make `status` exit 2, update the exit-code wording in `cli/README.md` "Stability contract (1.0)", adjust the test, log it. | claude-agent/sonnet |

## Phase 3: Quiet tests and platform coverage

**Value:** Test output shows only real problems, and CI proves the CLI and the installer on Linux and macOS,
including macOS's bash 3.2.
**Done when:** `cd cli && npx vitest run --project web 2>&1 | grep -c "scrollTo"` prints `0`. Both workflows show
`ubuntu-latest` and `macos-latest` jobs. The scripts workflow runs `/bin/bash scripts/test/setup.test.sh` on macOS, and
the logged `BASH_VERSION` starts with `3.2`.

| Done | Task | Model |
|---|---|---|
| [x] | `cli/packages/web/src/test/setup.ts`: stub `window.scrollTo` (and `Element.prototype.scrollTo`/`scrollIntoView` if the run shows them) inside the existing `typeof window` block, with a comment like the matchMedia one. Check that no other jsdom "not implemented" warnings remain. | claude-agent/haiku |
| [x] | `.github/workflows/cli.yml`: add `os: [ubuntu-latest, macos-latest]` to the matrix (keep Node 22 and 26, `fail-fast: false`). Fix any macOS-only failure in the tests (pty, paths, `/private/var` realpaths) and log each fix. | claude-agent/sonnet |
| [x] | `.github/workflows/scripts.yml`: add a `macos-latest` job that runs the same steps. On macOS, print `/bin/bash --version` and run `/bin/bash scripts/test/setup.test.sh`. Keep shellcheck on Ubuntu only. Fix any bash 3.2 failure in `setup.sh` or its tests. | claude-agent/sonnet |
| [x] | Add `workflow_call` to `cli.yml` and `scripts.yml`, and make `release.yml` call both and put its publish job in `needs` on them. Then a tag never publishes before the full Linux and macOS matrix has passed. Note this in `cli/README.md` "Releasing". | claude-agent/haiku |

## Phase 4: Upgrade, uninstall and clean-machine install

**Value:** Users moving from 0.x to 1.0 have a migration note. CI proves that installing over an old install, and
then uninstalling, leaves `~/.claude`, `~/.copilot` and `~/.config/opencode` correct, and that a fresh machine installs
cleanly.
**Done when:** The new `setup.test.sh` upgrade cases pass under `bash` and `/bin/bash`. A `clean-install` CI job runs
a real `setup.sh install --all --yes --source .` on a fresh Ubuntu `HOME`, then `agentry status --json`, then
`uninstall --all --yes`, and asserts that nothing setup recorded is left (backups excepted). `cli/CHANGELOG.md` has an
"Upgrading from 0.x" section, linked from `README.md`.

| Done | Task | Model |
|---|---|---|
| [x] | `scripts/test/setup.test.sh`: upgrade cases built on the existing `old_install` 0.8 helper. Run `install --all --yes` over it and assert: one `config` part in the manifest (no stale `copilot` or `opencode` parts), no duplicate MCP, `instructions`, hook or rule entries in Claude, Copilot or OpenCode, user-edited entries kept, and a backup per changed file. Then `uninstall --all --yes` leaves only user content. Run it twice to prove it is idempotent. Also cover a 0.9 install upgraded by the current one. | claude-agent/opus |
| [x] | Add a `clean-install` job to `scripts.yml` (Ubuntu, Node 24.15+, real npm, fresh `HOME` under `$RUNNER_TEMP`). Install the CLI from `npm pack` of `cli/` so it tests this commit, run `setup.sh install --all --yes --source "$GITHUB_WORKSPACE"`, `agentry status --json` and `agentry doctor --json` (validated against the phase 1 snapshots' keys), then `uninstall --all --yes`, and diff the `HOME` file list. | claude-agent/sonnet |
| [x] | Migration note: add "Upgrading from 0.x" to `cli/CHANGELOG.md`. Cover the commands removed in 0.9 (`agentry copilot`, `agentry opencode`, `sync --to`), the `copilot` and `opencode` setup parts now being aliases, what a re-run of `setup.sh install` changes in each user folder, and how to roll back (`uninstall`, `fix --undo`, backups path). Link it from `README.md` "Install on any machine". | claude-agent/sonnet |
| [x] | Fix (found by the upgrade test): uninstall left `~/.copilot/settings.json` and `mcp-config.json` as `{}` when setup had created them. The copilot report now lists `created` files and remove deletes them once they are `{}` again. Also, a Copilot instructions or hook file an earlier setup wrote and nobody edited (its sha256 is in the manifest) was never refreshed, so it stayed stale after an upgrade; it is now updated after a `.bak` copy. Tests in `apply-global-copilot.test.mjs`. | claude-agent/opus |
| [x] | Fix (found by the upgrade test): after an upgrade replaced a copied file (a rule or helper whose repo version changed), `setup.sh status` said `config: partial … changed since install`, because the manifest keeps the old and the new sha256 and `configStatus` checked each entry on its own (it also counted the file twice). It now groups files by path, settings by key, hooks, MCP and instructions entries by name, and accepts any recorded value. Test in `setup-manifest.test.mjs`. | claude-agent/opus |
| [x] | Fix (found by the upgrade test): the `trail` manifest part recorded the config part's SessionStart hooks as trail's, because setup diffed `settings.json` at manifest time, after the config part had written it. It now diffs the copy taken right after `trail init` (it was taken and never used). Test in `setup.test.sh` "full install with wiring". | claude-agent/opus |
| [x] | Fix (follow-up from the upgrade test): upgrades only added what was missing, so a value a later release changes stayed old (a changed hook command ran beside the old one). Apply now reads the install manifest: a settings key or MCP entry still equal to a recorded value moves to the repo version after a backup, and is recorded; one the user edited is kept and reported `changed since install; kept`; a recorded hook command the fragment no longer has is taken out and forgotten (report `dropHooks`). The reports record MCP values (`mcpValues`, additive) for Claude, Copilot and OpenCode, and uninstall and `config-status` accept them. 0.9 manifests without values stay add-only for MCP. Tests in `apply-global-upgrade.test.mjs` and `setup.test.sh` ("values setup wrote that changed between versions", "changed values over a 0.9 manifest"). | claude-agent/opus |

## Phase 5: Release candidate, then 1.0.0

**Value:** 1.0.0 ships only after it has run on the user's real machines, and the tag and the npm package match
`main`.
**Done when:** `npm view @ersanyamarya/agentry-cli dist-tags` shows `next: 1.0.0-rc.<n>` and later
`latest: 1.0.0`. The user confirms the rc ran on each of their machines with no open issue. `v1.0.0` points at the
squash commit on `main`, and the README pinned one-liner works with `v1.0.0`.

| Done | Task | Model |
|---|---|---|
| [x] | Bump `cli/package.json` (and the lockfile) to `1.0.0-rc.1`. Move the `Unreleased` changelog lines under `1.0.0-rc.1` with the contract and the upgrade note linked. Ask the user, then tag `v1.0.0-rc.1` on the branch and push the tag so `release.yml` publishes to `next`. | claude-agent/haiku |
| [x] | Write the rc checklist into this plan's Decisions log: per machine, the pinned install (`--ref v1.0.0-rc.1`), `agentry status`/`doctor`/`sync --dry-run`, a shelf on/off, an upgrade over that machine's existing install, and an uninstall dry run. The user runs it on their machines. Fix each reported issue as a new row, then cut `rc.2` and so on. | claude-agent/sonnet |
| [x] | When the user signs off: bump to `1.0.0`, finalize the `1.0.0` changelog entry, run the full test command, and regenerate the README cover if any component counts changed. Ask the user, then squash-merge `release-1.0-readiness` into `main`, tag `v1.0.0` on the squash commit and push it. Confirm that `release.yml` published `latest`. | claude-agent/haiku |

## Out of scope

- Publishing `core`, `tui` or `web` as separate npm packages, or a semver policy for them.
- Pinning trail or context-mode versions in setup (only agentry follows `--ref`).
- A Windows CI job or Windows support.
- Changing OpenCode skills from `native` to copied shares, or syncing uncommitted repo edits into the shelf (logged as
  follow-ups if phase 2 finds them needed).
- Release tooling such as changesets or semantic-release; the release step is a tag plus one workflow.
- A stability promise for TUI keys, web UI layout or human-readable output.
- New contract docs under `docs/` (the contract lives in `cli/README.md`).

## Decisions log

| Date | Decision |
|---|---|
| 2026-12-07 | Scope: all six readiness gaps from the brief, in six phases. |
| 2026-12-07 | Branching: one branch `release-1.0-readiness`, squash-merged into `main` at the end. Because a squash drops the branch commits, `v0.9.0` goes on the existing `main` commit `b782e44`, rc tags go on branch commits (they stay reachable through the tag), and `v1.0.0` goes on the squash commit on `main`. |
| 2026-12-07 | Roster: SMALL `claude-agent/haiku`, MID `claude-agent/sonnet`, LARGE `claude-agent/opus`. |
| 2026-12-07 | Tag scheme `v<semver>`. Prereleases publish to the npm `next` dist-tag. |
| 2026-12-07 | Workspace packages stay `private: true` at `0.0.0`. They are bundled, never published, so aligning their versions adds churn with no effect. pack-check guards `private`. |
| 2026-12-07 | Found: CI runs only on `ubuntu-latest`, so macOS and bash 3.2 are untested today. Phase 3 adds them. |
| 2026-12-07 | Found: status, doctor and scan JSON already carry `version: 1`. The contract builds on that field, not a new one. |
| 2026-12-07 | The contract and release steps go in `cli/README.md` and the migration note in `cli/CHANGELOG.md`, because the brief allows no new `docs/` files besides this plan. |
| 2026-12-07 | Gap to confirm with the user: whether `NPM_TOKEN` (or npm trusted publishing) is set up for the repo before phase 0's workflow is first used. |
| 2026-12-07 | Phase 0: `v0.9.0` created locally as an annotated tag on `b782e44` (user-approved), not pushed. The tag points at `docs: one action for every agent; release 0.9.0`. |
| 2026-12-07 | Phase 0: `--ref` accepts `main` or `v<semver>` (prerelease allowed, for example `v1.0.0-rc.1`). On `main` there is no `--branch` and agentry stays `@latest`. A pinned ref also moves `UTILS_URL` and the printed `SETUP_URL` to that ref (an explicit `AGENTRY_LABS_UTILS_URL` still wins). |
| 2026-12-07 | Phase 0, surprise: the test fakes broke with `--branch` (fake git read the clone target as `$5`; fake npm only stripped `@latest`). Fixed both: fake git uses the last argument, fake npm strips any `@version`. |
| 2026-12-07 | Phase 0, surprise: setup skips the tool step when `agentry` is already on PATH, so a dry run on a machine that has agentry does not print `@0.9.0`; the "Done when" check holds on a clean PATH (covered by the new tests). An existing install is never re-pinned by `--ref`. |
| 2026-12-07 | Phase 0: `release.yml` validated with `actionlint` (clean). It uses Node 24, `package-manager-cache: false` and `id-token: write`, per the npm provenance docs (https://docs.npmjs.com/generating-provenance-statements, checked by web fetch because Context7 was not callable in this session). Provenance needs `package.json` `repository` to match the GitHub repo; it does (`ersanyamarya/agentry-labs`). `NPM_TOKEN` is still unconfirmed (see the last row above). |
| 2026-12-07 | Phase 1: `shelf status --json` had no `version` field. Added `version: 1` (first key, additive) so all five covered documents share one check; `shelf.test.ts` updated. The other `--json` outputs (`hook list`, `backups list`, `catalog list`, `agents list`, `rules list`, `scan --find-skill`) stay unversioned and outside the 1.0 contract (conservative). |
| 2026-12-07 | Phase 1, surprise: `status` with a path that is not a folder exits 1, while `doctor` and `scan` exit 2. Documented at first; reversed in phase 2 (next rows). |
| 2026-12-07 | Phase 1, conservative promises: only the fields listed in the contract are stable (the rest of each document, such as the Copilot inventory detail, is informational); enum values and doctor finding ids can be added in a minor release; message text, token numbers, list order and the `shelf status` group `state` text are not covered. A field removal or rename bumps `version` and needs a major release. |
| 2026-12-07 | Phase 1: `json-contract.test.ts` snapshots shapes, not values: object keys, leaf types, array items merged into one shape (a key only some items have is marked `key?`), and the literal top-level `version`. It also covers `shelf status --json`. The fixture uses an absolute MCP command and a PATH without trail, so its doctor findings (`copilot-coauthor`, `unset-placeholder`, `copilot-cannot-see`) come from the fixture, not the host. Checked: renaming `repoKey` in `status.ts` fails it. |
| 2026-12-07 | Phase 2: `docs/copilot-agent-sharing.md` deleted, not rewritten. `cli/docs/copilot-config-sources.md` is the Copilot spec and does not describe sharing, so the shipped behaviour (50d67b0: agents written as translated files in `~/.copilot/agents/`, alias models refused, unhandled fields dropped with a warning, outside edits left alone, drift in `share-drift.ts`) went into the README note, the `CLAUDE.md` note and a changelog `Unreleased` line. Left alone: `docs/agent-sharing-plan.md` is the old, now stale plan (its tasks still read TODO); it holds no "not yet implemented" text. Deleting it is the user's call. |
| 2026-12-07 | Phase 2, OpenCode skills: `native` holds. No `opencode` on PATH; used the desktop app's `opencode-cli` 2.4.4. It has no skill-listing command, so `api skill.list` was used. On the real background service (read-only request) the user skills load from `~/.claude/skills` while `~/.config/opencode/skills` is empty. The temp-HOME run proved only that the five discovery paths are watched; its standalone `skill.list` was empty (built-ins too), so it proves nothing either way. No model call was made. Recorded as such in `cli/docs/opencode-support.md`. |
| 2026-12-07 | Phase 2, repo skill edits: checked on a temp home with a temp clone as `AGENTRY_CATALOG_REPO` (built `cli/dist`). `catalog add phased-plan` put it in `~/.claude/skill-shelf/general/`; after a committed edit, `catalog update --dry-run` said "up to date" until `catalog refresh` ran, then showed `overwrite SKILL.md`. So `refresh` is required after every commit, and the doc says so. Used the bare skill name (`phased-plan`) for add and update. Nothing needed fixing. |
| 2026-12-07 | Phase 2, extra row (coordinator decision): `status` with a non-folder path now exits 2, like `doctor` and `scan`, so 1.0 ships one rule (2 = agentry did not run). Done before 1.0 because changing an exit code afterwards would be a breaking change. `inventory.test.ts` asserts 2; README contract wording updated. |
| 2026-12-07 | Phase 3: jsdom noise was only `window.scrollTo` (7 warnings); stubbed it in the web test setup. `Element.prototype.scrollTo`/`scrollIntoView` showed no warnings, so they are not stubbed. `grep -c scrollTo` and `grep -ci "not implemented"` both print 0. |
| 2026-12-07 | Phase 3: both workflows now run on `ubuntu-latest` and `macos-latest` (`fail-fast: false`; Node 22 and 26 kept in cli.yml). Shellcheck stays Linux-only; the macOS scripts job also prints `/bin/bash --version` and `BASH_VERSION`, then runs `/bin/bash scripts/test/setup.test.sh`. No test code needed a macOS fix: this machine is macOS (Darwin, `/bin/bash` 3.2) and the full CLI suite plus `/bin/bash scripts/test/setup.test.sh` already pass here, so the pty, `/private/var` and bash 3.2 risks do not show up. The real `macos-latest` runner (Apple silicon, Homebrew `bash` first on PATH) has not been run; first CI run is the check. |
| 2026-12-07 | Phase 3, surprise: with only a `paths` filter, `on: push` also fires on tag pushes (GitHub does not apply path filters to tags), so a `v*` tag would run `cli.yml` and `scripts.yml` on their own besides the copies `release.yml` calls. Added `branches: ["**"]` to both `push` triggers so tags run them only through `release.yml`. |
| 2026-12-07 | Phase 3: `release.yml` calls `./.github/workflows/cli.yml` and `scripts.yml` (`workflow_call`, no inputs or secrets needed) and `publish` has `needs: [cli, scripts]`. The called jobs use the default token permissions (publish keeps its own `id-token: write`). `actionlint` is clean. The publish job still repeats lint, typecheck, test and pack:check on Linux; kept as is (cheap, and phase 3 asked for nothing more). |
| 2026-12-07 | Phase 4, reading of "one `config` part, no stale `copilot` or `opencode` parts": the manifest keeps `copilot` and `opencode` as their own keys by design (2026-12-04 row in `docs/decisions.md`: "Manifest keys stay separate, so 0.8 installs uninstall"). So the upgrade test asserts the exact part set `agentry config context-mode copilot opencode trail`: one `config`, no part beyond the per-agent ones, and no duplicate entry inside any part. Folding the two keys into `config` would change the manifest format for no user-visible gain, so it was not done. |
| 2026-12-07 | Phase 4, how old installs are simulated: `git diff cb15e41 b782e44` (0.8 → 0.9) touches only `setup.sh` and tests, and `git diff b782e44 HEAD` changes `global/` only by adding the agentry-sync hook and helper. `rules/`, `global/mcp.json` and `global/copilot/` have not changed since 2026-11-15. So `old_root` in `setup.test.sh` is today's tree without agentry-sync, and `old_manifest` drops the Copilot `created` list that only 1.0 records. The tests cannot `git show v0.9.0`, because CI checks out with depth 1 and no tags. Cross-check: one scratch run with the real `v0.9.0` tree (`git archive`) installed `--all`, upgraded and uninstalled gave the same result. |
| 2026-12-07 | Phase 4, upgrade behaviour the tests pin: a 0.8 or 0.9 install upgraded by today's adds only the agentry-sync hook and helper, with a `settings.json.bak-*`. A second run applies nothing and changes no byte. User hooks, keys, MCP servers, Copilot files and OpenCode entries (and its JSONC comment) are kept. A user-edited JSON entry stays through upgrade and uninstall. A user-edited copy of a Claude rule or helper is replaced on upgrade with the edit kept in `<file>.bak-*`, as the 1.0 contract says. After uninstall only user content is left, besides backups and the tool records of kept CLIs. Limit: a `~/.copilot/settings.json` or `mcp-config.json` that 0.9 or earlier created was never recorded, so uninstall leaves it as `{}` (harmless, Copilot reads `{}` as empty). |
| 2026-12-08 | Phase 4, follow-up, fixed: upgrades only added what was missing, so a value a later release changed stayed old, a changed hook command was appended beside the old one, and an MCP entry no longer equal to the repo was kept at uninstall. Now the install manifest's recorded value is the truth for "setup wrote this". `apply-global.mjs` (Claude), `copilot-global.mjs` and `opencode-global.mjs` replace a settings key (Claude, Copilot) or MCP entry (all three) that differs from the repo only while it equals a recorded value, back up first (`.bak-*` for Claude and Copilot, `backups/agentry-setup/` for OpenCode) and record the new value. A value the user edited is kept and reported `changed since install; kept`; one with nothing recorded keeps the old message and add-only behaviour. A recorded Claude hook command the fragment no longer has is removed from `settings.json` (other hooks in the same entry stay) and from the manifest through a report-only `dropHooks` list that `setup-manifest.mjs record` applies. Reports gain `mcpValues: [{name, value}]`; the manifest stays `version: 1` and a 0.8/0.9 manifest still upgrades and uninstalls. Uninstall and `config-status` accept any recorded value as setup's. Checked by `apply-global-upgrade.test.mjs` (10 cases over the three targets) and two `setup.test.sh` cases. |
| 2026-12-08 | Phase 4, follow-up fix, judgment calls (conservative where it was a choice): (1) any value recorded for a key or server counts as setup's, the same rule uninstall and `config-status` already used, so a user who sets a value back to an older setup value gets it moved on the next upgrade. (2) A recorded hook command the fragment dropped is removed too, not only one that changed: the data cannot tell "changed" from "dropped", a stale hook runs code at every session start, and uninstall would remove it anyway. The fragment has dropped no hook since manifests exist (0.8), so no install today is affected. (3) Backfill: a 0.x install recorded only MCP names, so a run records the value of a server that setup added (its name is recorded) and that still equals today's repo entry, printed as `- record: …`; setup.sh then records the report even though the step says "already applied". Uninstall already treated such an entry as setup's. A recorded server that differs from the repo with no value recorded stays add-only. (4) OpenCode `instructions` entries stay add-only: they are paths, not values, and a rule dropped from the repo keeps its copied file in `~/.claude/rules` too. (5) Settings keys or servers the repo dropped entirely are left in place, as before. |
| 2026-12-07 | Phase 4, found, not fixed (outside the phase): `shellcheck scripts/setup.sh scripts/utils.sh scripts/test/*.sh` (the Linux step in `scripts.yml`) already fails on the branch tip before phase 4, with 4 findings in `setup.test.sh` from 1987feb and e9591aa (SC2016, SC2086, SC2088 ×2). Phase 4 adds no new finding. |
| 2026-12-07 | Phase 4, `clean-install` job: its steps live in `scripts/test/clean-install.sh <work dir>`, so CI and a local run do the same thing. It puts HOME, the npm prefix, the npm cache and TMPDIR under `<work>` (`$RUNNER_TEMP/clean-install` in CI), and PATH holds only node's folder and the system bins. It builds the CLI in a copy of `cli/` (plus the logo files the web prebuild reads), runs `npm pack`, and installs the tarball, trail, context-mode and `@anthropic-ai/claude-code` (`claude` is required, or the context-mode step fails) with real npm before setup runs. So setup's tool step says "already installed", and the CLI under test is this commit's: setup.sh with `--all` would otherwise install `agentry@latest` over it. The tool-install path itself stays covered by the fake-npm cases in `setup.test.sh`. It creates an empty `~/.config/opencode` so the OpenCode step runs too. Copilot is skipped, since there is no CLI on the runner. Checks: `doctor --json` exits 0. `status --json` and `doctor --json` have `version: 1` and every object key of their phase 1 snapshot (`scripts/test/lib/json-keys.mjs`; arrays and `key?` are skipped, extra keys allowed). After uninstall, `scripts/test/lib/leftovers.mjs` finds no recorded file, hook, settings key, MCP server, OpenCode entry or manifest, `~/.claude/{rules,helpers,hooks,agentry}` hold no file besides `.bak-*`, and `~/.config/opencode` is empty again. The before/after HOME file list is printed for information. Expected extras that stay: Claude Code's `~/.claude.json` bookkeeping, context-mode's plugin cache, `known_marketplaces.json` and marketplace entry (its npm folder still exists), `~/.context-mode/`, `~/.trail/`, and the `.bak-*` and backup folders. |
| 2026-12-07 | Phase 4, `clean-install` validation, exactly: `actionlint` is clean, and `shellcheck` has no finding in `clean-install.sh`. The script ran end to end on this Mac (Darwin, `/bin/bash` 3.2, Node 26.8.1, npm 11.19.0) against the real npm registry and exited 0: CLI packed from this checkout (version still 0.9.0), trail 0.30.5, context-mode 2.2.7 with a real `claude plugin` install, Claude Code 2.1.337. Changing a key in a copy of the snapshot made `json-keys.mjs` fail. Putting a recorded file and OpenCode entries back made `leftovers.mjs` report them. Not exercised: the job on GitHub's `ubuntu-latest` runner, Node 24 (the job pins 24; locally it was 26), GNU tar and find, and the runner's network. The first CI run is the check. The job is in `scripts.yml`, whose `paths` filter does not include `cli/**`: a CLI-only change does not run it, but `release.yml` calls `scripts.yml`, so every release does. |
| 2026-12-07 | Phase 4, migration note claims checked against the code: with the built CLI on a temp home, `agentry copilot status` and `agentry opencode share x` exit 2 ("Unknown command"), and `agentry sync --to copilot` exits 2 ("Unknown option '--to'"). `fix --undo` reads only `<config>/backups/agentry` (`paths.ts` `backupsDir`), so setup's `backups/agentry-setup/` sets and `.bak-*` copies are restored by hand. The alias notice and the `config` detection rules (Copilot needs the `copilot` CLI on PATH and the folder, OpenCode only the folder) come from `setup.sh`. The tool step skips only when every selected CLI is on PATH, and then `--ref` never re-pins. The note lives at the top of `cli/CHANGELOG.md` and the README links it. |
| 2026-12-07 | Phase 4, found and fixed (docs): the pinned one-liner from phase 0 (`…/v0.9.0/scripts/setup.sh \| bash -s -- … --ref v0.9.0`) exits 2 (`unknown argument '--ref'`), because `--ref` was added after `v0.9.0`; checked by running the `v0.9.0` script. `README.md` and `CLAUDE.md` now show `v1.0.0` and say `--ref` exists from 1.0.0 on. To pin 0.9.0, use the `main` script with `--ref v0.9.0` (in the upgrade note). Also fixed `README.md`: the Copilot step of `config` needs the `copilot` CLI on PATH as well as `~/.copilot`. |
| 2026-12-08 | Publishing: no `NPM_TOKEN`. `npm login` now gives a short session token (about 2 hours) and granular tokens cap at 90 days, so `release.yml` uses npm trusted publishing (OIDC): it publishes without a token or secret, adds provenance on its own, and has a guard for npm 11.5.1 or later. One-time setup on npmjs.com is in `cli/README.md` "Releasing". Because the publish step is in `release.yml` itself (the called workflows do not publish), the `workflow_call` caveat in the npm docs does not apply. Packages configured after 2026-09-03 default to `npm stage publish` only, so `npm publish` has to be ticked as an allowed action. Untested until the first rc tag. |
| 2026-12-08 | Release history backfilled with the `release` skill's conventions: tags `v0.1.0` to `v0.9.0` (no `v0.5.0`: it has no changelog entry and was never published) and GitHub releases for each, with the changelog text as notes. Each tag is on the commit whose `cli/` matches the published npm tarball (README, CHANGELOG and version compared for all nine published versions). `v0.9.0` therefore moved from `b782e44` to `5708661`: the tarball matches `5708661`, not the release commit. `v0.8.0` is tagged on `cb15e41` but was never published to npm (its release says so). The ten tags were pushed in one push (GitHub starts no workflows for more than three tags at once; the old commits still have path-filtered workflows that would have run on each). `v1.0.0-rc.1` has a prerelease GitHub release. |
| 2026-12-08 | The `release` skill (PR #2) and a changelog-insert fix found by a write rehearsal on a clone (PR #3) are on `main`; `release-1.0-readiness` has merged `main` with no conflicts. Rehearsal of `apply --version 1.0.0 --write` on a throwaway clone: one commit touching `cli/package.json`, `cli/package-lock.json` and `cli/CHANGELOG.md`, an annotated `v1.0.0` tag, nothing pushed. 1.0.0 itself is not cut: the rc checklist on the user's machines comes first. |
| 2026-12-09 | rc checklist, run by the coordinator (not yet on the user's other machines). Sandbox runs with a temp HOME, a private npm prefix and the real registry, via the real curl one-liner at the tag: (a) fresh pinned install of `1.0.0-rc.1` and (b) an upgrade over a real 0.9.0 install (tree of tag v0.9.0). Both passed: `--ref v1.0.0-rc.1` installs agentry 1.0.0-rc.1; `status` and `doctor` JSON have `version: 1`; `sync --dry-run` ok; `catalog refresh`, `catalog add`, `shelf on` and `shelf off` link and unlink a skill; a second install run says "Nothing to add"; `uninstall --dry-run`, `uninstall` (only the tool records stay in the manifest, by design) and `uninstall --remove-tools` (manifest gone, agentry removed); no recorded file, hook, MCP entry or OpenCode entry left. Read-only run of the published `next` build against the real home: `status` and `doctor` version 1, doctor 0 findings, `sync --dry-run` nothing to sync. The script is not committed (scratch). |
| 2026-12-09 | Found by that run and fixed: (1) `setup.sh uninstall --dry-run` without `--source` (the curl one-liner) printed the clone, did not run it and failed on the first preview step; `ensure_source` now clones for real in a dry run (test fails without the fix, 373 setup tests pass). (2) A re-run of the installer over a 0.9.0 install leaves the CLI at 0.9.0, because setup skips tools already on PATH; the "Upgrading from 0.x" note and the README now say to update the CLI first (`npm install -g @ersanyamarya/agentry-cli@latest`). Not a bug: a fresh install has no shelf bundles until `agentry catalog refresh` and `catalog add`. |
| 2026-12-09 | Problem 2 fixed in the installer, not only in the docs: with a pinned `--ref v<semver>`, `setup.sh` now moves an already installed agentry to that version (it prints "moving it to X"); an installed agentry already at the pin, or any install without `--ref`, is left alone as before. Tests: 4 new cases in `setup.test.sh` (fail without the fix; 377 pass under `bash` and `/bin/bash`). Supersedes the 2026-12-07 row saying `--ref` never re-pins an existing install. |
| 2026-12-12 | Release of 1.0.0 authorised by the user ("release it if everything works") after a full re-check: CI green on `6a21870` (Ubuntu and macOS), local runs of every suite, shellcheck, actionlint, pack:check, and the rc checklist sandbox runs of 2026-12-09. The changelog's CLIs bullet was corrected to match the pin fix. 1.0.0 is cut with the `release` skill (`apply --write`), the branch is squash-merged, and `v1.0.0` is tagged on the squash commit on `main`. The rc checklist was run by the coordinator in sandboxes, not on the user's other machines.
