# Version files and lockfiles per ecosystem

`release.mjs` edits each version line in place (text edits, no re-serialization), so key order, indentation and comments stay as they were. Only tracked files are read (`git ls-files`), so `node_modules`, build output and anything ignored is skipped.

| Ecosystem | Version file and field | Private or skipped when | Lockfile | Refresh command (run in the lockfile's folder) |
| --- | --- | --- | --- | --- |
| npm | `package.json` top-level `"version"` | `"private": true`, version `0.0.0`, no version | `package-lock.json`, `npm-shrinkwrap.json` | `npm install --package-lock-only --ignore-scripts` |
| pnpm | `package.json` per package; members from `pnpm-workspace.yaml` `packages:` | as npm | `pnpm-lock.yaml` | `pnpm install --lockfile-only --ignore-scripts` |
| Yarn | `package.json`; members from `"workspaces"` | as npm | `yarn.lock` | Berry (`.yarnrc.yml` or `__metadata` in the lock): `yarn install --mode=update-lockfile`; classic: `yarn install --ignore-scripts` |
| Bun | `package.json` | as npm | `bun.lock`, `bun.lockb` | `bun install --lockfile-only` |
| Nx | the `package.json` (or other manifest) next to each `project.json` | a `project.json` with no manifest beside it has no version to bump and is listed as `nx-no-version-file` | the package manager's lock | as that package manager. `nx release` config in `nx.json` is not read; when a repo uses `nx release`, prefer it and tell the user. |
| pub (Dart/Flutter) | `pubspec.yaml` `version:` | no version. A `publish_to: none` app at the root is still released (its version is the app version); a nested app is skipped by default | `pubspec.lock` | none: it does not record the package's own version |
| Cargo | `Cargo.toml` `[package] version`, or `[workspace.package] version` when members use `version.workspace = true` | `publish = false` | `Cargo.lock` | `cargo update --workspace` |
| Python | `pyproject.toml` `[project] version` or `[tool.poetry] version` | `dynamic = ["version"]` (the version lives elsewhere: report it, do not edit) | `uv.lock`, `poetry.lock` | `uv lock`; poetry.lock needs none |

## Flutter build numbers

`version: 1.4.2+7` has a build number after `+`. App stores need it to increase, so bumping to 1.5.0 writes `1.5.0+8`. To choose the number, pass `--version 1.5.0+20`. A non-numeric suffix is dropped. When the version core does not change, the line is left alone. `1.0.0+1` is what `flutter create` writes, so a repo still at that version and with no tag has probably never been released.

## Internal dependency pins

In a fixed-version monorepo, packages may pin each other (`"@scope/core": "^1.2.0"`). The script does not change dependency ranges. They appear among the hard-coded candidates, and the model decides whether each one moves with the release.

## Tools

`apply --write` checks that each lockfile tool is on PATH before it changes anything. A missing tool blocks the release; never install one without asking.
