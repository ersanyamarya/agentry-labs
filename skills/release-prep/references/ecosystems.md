# Version files per ecosystem

`prep.mjs` reads the version from these files. It only reads tracked files (`git ls-files`), so `node_modules`, build output and anything ignored is skipped. It never edits a version file.

| Ecosystem | Version file and field | Skipped when |
| --- | --- | --- |
| npm, pnpm, Yarn, Bun | `package.json` top-level `"version"`; workspace members from `"workspaces"` or `pnpm-workspace.yaml` | `"private": true`, version `0.0.0`, no version |
| Nx | the `package.json` (or other manifest) next to each `project.json` | a `project.json` with no manifest beside it has no version |
| pub (Dart/Flutter) | `pubspec.yaml` `version:` | no version. A root `publish_to: none` app counts; a nested one does not |
| Cargo | `Cargo.toml` `[package] version`, or `[workspace.package] version` when members use `version.workspace = true` | `publish = false` |
| Python | `pyproject.toml` `[project] version` or `[tool.poetry] version` | `dynamic = ["version"]` (the version lives elsewhere) |

## Comparing with the tag

The comparison uses the version core (`major.minor.patch` plus a prerelease). A Flutter build number after `+` is ignored, so `1.4.2+7` equals the tag `v1.4.2`. `1.0.0+1` is what `flutter create` writes, so a repo still at that version with no tag has probably never been released.

## Packages that pin each other

In a repo with one version, packages may pin each other (`"@scope/core": "^1.2.0"`). The script ignores dependency ranges. Whether they move with the release is the user's decision, not part of preparing the changelog.
