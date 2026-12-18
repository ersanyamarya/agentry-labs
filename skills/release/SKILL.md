---
name: release
author: Sanyam Arya
description: Cut a release in any git repo. Finds the version files, suggests patch/minor/major from the commits since the last tag, drafts the changelog entry and release notes, then bumps, commits and tags after the user approves. Never pushes unless asked. Use when the user asks to "cut a release", "release a new version", "bump the version", "tag a release", "prepare the changelog for X.Y.Z", "what version should this be", or "ship an rc".
argument-hint: "[version | patch | minor | major] [--pre rc]"
---

# Release

Plan, draft and cut one release. `scripts/release.mjs` does the exact work: tags, commits, version files, lockfiles, changelog moves, the commit and the tag. The model judges the version, writes the notes and decides which hard-coded mentions change. The user approves before anything is written, and again before anything leaves the machine.

Run this skill on a developer machine only, never in CI. Pushing the tag is what leaves the machine: when the repo has a tag-triggered workflow, that workflow builds, publishes and creates the forge release from the changelog entry. This skill never publishes a package or creates a release itself: it stops at the commit and the tag.

1. **Plan (read-only)**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/release.mjs plan --json` from inside the repo. Add `--pre <id>` when the user asks for a prerelease line (rc, beta).
   - Stop and report when `clean` is false, `branch` is null, or `unsure` names a problem the user must settle (mixed versions, no version file, no previous tag on this branch). Never guess past an `unsure` entry.
   - When `versioning.needsDecision` is true, ask once whether the repo uses fixed versioning (one version and one tag for the whole repo, the default) or independent per-package versions. Read `references/config.md`, and offer to save the answer in `.release.json`. Create that file only if the user agrees.
   - When `packages.selected` looks wrong (a private app should be released, a fixture was picked), say so and offer a `.release.json` `packages` or `ignore` entry. Read `references/ecosystems.md` for what each file and lockfile means.

2. **Decide the version with the user**
   - Read `references/bump-rules.md`.
   - Read the diff of every commit in `release.commits.unclassified` and classify it.
   - Look for the repo's compatibility contract (a README "Stability", "Compatibility" or "Versioning" section, `STABILITY.md`, or the changelog's own conventions). Check every change against it, whatever its commit type.
   - Present the suggestion, its reasons, the unclassified commits with the classification given to each, and the options (1.0.0 is always an explicit choice). When `bump.suggested` is null, say there is nothing worth releasing and stop unless the user still wants a release.
   - Wait for the user to confirm one exact version.

3. **Draft the notes**
   - Follow the humanize-and-unslop skill's style when it is installed. Otherwise write plain, specific sentences.
   - Changelog entry: start from `assets/changelog-entry.md.template` and match the style of the existing entries in `changelog.path`. Write user-facing changes grouped by kind, with no commit-hash dumps and no internal-only refactors. Merge an existing `Unreleased` body into the draft rather than dropping it.
   - Release notes: start from `assets/release-notes.md.template`. Add an "Upgrading from X" section only when the repo states a compatibility contract and something in it changed. When the repo's tag CI builds the release page from the changelog entry, the notes file is only worth writing if the page should read better than the changelog.
   - Write both drafts to a temp folder (`mktemp -d`), never inside the repo.
   - Hard-coded candidates (`hardcodedCandidates.shown`, `total` counts all): open each file and edit only the mentions that should name the new release, such as pinned install snippets, image tags and "current version" lines. Leave history alone: past changelog entries, "added in 0.9.0" notes, decision logs, test fixtures and dependency ranges of other packages. Note each edited file for `--include`.

4. **Show the dry run and get approval**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/release.mjs apply --version X.Y.Z --notes-file <tmp>/changelog.md [--include <edited file>]... [--check "<cmd>"]...`. It is a dry run by default.
   - For `--check`, use the configured `checks.configured` (they run automatically) and propose the commands in `checks.suggested`. Ask which to run.
   - Show the user the changelog entry, the release notes, the dry run's `edits` (file, before, after), the changelog heading, lockfile commands, checks, commit message and tag. Fix every entry in `blockers`.
   - Wait for explicit approval of this exact plan.

5. **Apply**
   - Re-run the same command with `--write`. It refuses a dirty tree (other than the release files and `--include` files) and an existing tag. Then it edits, refreshes lockfiles, runs the checks, commits `chore(release): X.Y.Z`, and creates the annotated tag.
   - On failure, read `error`, `leftState` and `recover`. Fix the cause and re-run the same command: it resumes from where it stopped. Never reset or delete anything without asking.

6. **Report and stop before pushing**
   - Report the commit, the tag, the files changed, the checks that ran, every entry in `warnings` (for example a lockfile that did not pick up the new version), and the release notes file path (for a repo whose tag CI does not create the release page, or to paste into it by hand).
   - Ask whether to push. Only after a clear yes, run `apply` again with the same version plus `--write --push`. That pushes the branch and the tag, nothing else; if the repo publishes from a tag, that push is what starts it, release page included. Never publish or create a release by hand, and never push without that yes.
