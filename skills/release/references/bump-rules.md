# Bump rules

`release.mjs plan` applies these rules to the commits since the last tag reachable from HEAD and prints a suggestion with its reasons. The suggestion is advice. The user confirms the final version.

## Commit types

Commits are read as Conventional Commits (`type(scope)!: subject`). A leading gitmoji (`✨ feat: ...` or `:sparkles: feat: ...`) is ignored.

| Commits since the last tag | Level |
| --- | --- |
| Any breaking change: `!` after the type or scope, or a `BREAKING CHANGE:` / `BREAKING-CHANGE:` footer | major |
| `feat` | minor |
| `fix`, `perf`, `refactor`, `revert` (also git's `Revert "..."`) | patch |
| Only `docs`, `chore`, `test`, `ci`, `style`, `build` | none: nothing worth releasing |

The highest level wins. Merge commits are skipped.

## Pre-1.0 (0.x)

- A breaking change bumps the minor version: 0.9.3 becomes 0.10.0.
- `feat` bumps minor and `fix` bumps patch, as above.
- 1.0.0 is never suggested. It is always listed as an option, because declaring the API stable is the user's decision.

## Prereleases

- From `X.Y.Z-rc.N`, the suggestion is `X.Y.Z-rc.(N+1)`, and promotion to `X.Y.Z` is listed as an option.
- With no releasable commits since the prerelease, the suggestion is promotion to `X.Y.Z`.
- `plan --pre rc` starts a prerelease line: from 1.2.0 with a `feat`, it suggests `1.3.0-rc.1`. A new line starts at `.1`.
- Prereleases are tagged like any version. The repo's own publish workflow decides the npm dist-tag or channel.

## First release

With no tag yet, the suggestion is the version already declared in the files (for example `0.1.0`). Bumps from it are listed as options.

## Unclassified commits

A commit that does not follow the convention is listed under `unclassified` and does not move the suggestion. Before accepting the suggestion:

1. Read each unclassified commit's diff (`git show --stat <sha>`, then the relevant hunks).
2. Classify it yourself: does it add a capability, fix a bug, or remove or change something users rely on?
3. Raise the level if one of them is a breaking change or a feature.

## Checking against a compatibility contract

Some repos say what counts as breaking for them: a README section such as "Stability contract", "Compatibility", "Versioning" or "Semver policy", a `STABILITY.md`, or the CHANGELOG's own wording. When one exists, read it and check every change against it, including `docs`, `chore` and `refactor` commits: a "refactor" that renames a CLI flag the contract covers is breaking, whatever its commit type says. The contract wins over the commit type.

## Scope of commits

With fixed versioning, every commit since the tag counts. When the versioned packages sit in subfolders, `plan` says how many commits touch none of them. Treat those as candidates to leave out of the changelog, not as reasons to bump.
