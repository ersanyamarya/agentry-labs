---
name: release-prep
author: Sanyam Arya
description: Prepare a release in any git repo. Reads the last git tag, checks that the version files are ahead of it, reads the commits since the tag, and drafts the changelog entries (root and one per publishable package) for the user to confirm before anything is written. Never bumps a version, and commits, tags or pushes only after the user says yes to each. Use when the user asks to "prepare a release", "write the changelog for the release", "draft release notes", "is the version bumped", "what changed since the last tag", or "prep the changelog for X.Y.Z".
argument-hint: "[--from <tag>]"
---

# Release prep

Prepare the changelog for one release. `scripts/prep.mjs` does the exact work: the last tag, the version check, the commits with the files each touched, the changelog files and the insert. The model reads unclear commits, writes the entries, and shows them before anything is written. The git tag is the only source of truth for what the last release was.

The skill never bumps a version and never publishes; the version is the user's, and a pushed tag is what starts the repo's own pipeline. After the changelog is written it asks the user to review it, then offers to commit, tag and push. It does each of those only after an explicit yes for that action, and otherwise prints the commands for the user to run. Work from any branch: a release branch, or main with the release cut later.

1. **Read the state (read-only)**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/prep.mjs prep` from inside the repo. Add `--from <tag>` when the user names another starting tag, for example on a release branch.
   - Report what `unsure` says and ask the user to settle it. Read `references/config.md` when a detected package or changelog path looks wrong, and offer a `.release.json` entry. Create that file only if the user agrees. Read `references/ecosystems.md` for what each version file means.

2. **Check the version against the tag**
   - Read `version.verdict` and report the tag, the version files and the verdict:
     - `ahead`: say "the version is X, the last tag is Y" and ask the user to confirm that X is the release.
     - `not-bumped`, `behind`, `mixed` or `no-version-file`: stop, say what the files hold, and ask the user to fix the version first. Do not edit version files.
     - `no-tag`: this is the first release; confirm the version with the user.
   - Wait for the user to confirm the version before drafting.

3. **Read the commits**
   - `commits.shown` lists each commit with its message, type and files. Use the message when it says what changed.
   - Read the diff (`git show <sha>`) when a message is vague, when `commits.unclassified` lists it, or when the files suggest more than the message says, for example a `fix:` that changes a public flag. Never rely on the type alone.
   - Each entry in `changelogs` names the commits (`commits`) that belong to it: the root changelog gets every commit, a package changelog only those that touched its folder.

4. **Draft the entries**
   - Follow the humanize-and-unslop skill's style when it is installed. Otherwise write plain, specific sentences.
   - Start from `assets/changelog-entry.md.template` and match the style of the existing entries in that changelog (headings, bullets, tense). Write what a reader would notice, with no commit-hash dumps.
   - One entry per changelog with commits: the root, and each package where `changed` is true. A package with no changes gets no entry. Some repos still publish it, so that all packages stay at one version; that is no reason to add one. The root entry lists what changed across the repo, so it is complete without the package entries.
   - Skip a changelog where `hasEntryForVersion` is true unless the user wants it replaced.
   - When `unreleased` is `has-entries`, merge that text into the entry and set `"replaceUnreleased": true`.
   - The release page is usually built from the changelog entry, so the entry is also the release notes. Write no separate notes file.
   - A package changelog that does not exist yet: ask the user whether to create it.

5. **Show the drafts and ask**
   - Show every entry with its target file and heading. Wait for the user's confirmation or edits.
   - Write the confirmed entries to a file in a temp folder (`mktemp -d`), never in the repo, as `{"entries":[{"path","version","body","replaceUnreleased"?}]}`.

6. **Write**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/prep.mjs write --entries <file>` for a dry run, then again with `--write` after the user agrees. It is all or nothing, leaves a version that already has an entry, and touches only the changelog files.
   - Report the files changed.

7. **Ask for a human review**
   - Ask the user to read the changed changelog files (`git diff` on them) and to edit anything they want. Wait for them to say it is right. Do not go on until they do.

8. **Offer the release steps**
   - Show what is left, with the exact commands, using the version and the tag name from step 2 (`tag.prefix` plus the version):
     1. Commit the version files and the changelogs: `git add <those files>` and `git commit -m "chore(release): X.Y.Z"`. Follow the repo's commit style from `git log` when it differs.
     2. Tag: `git tag -a <prefix>X.Y.Z -m "X.Y.Z"` on that commit.
     3. Push the branch and the tag: `git push <remote> <branch> <tag>`. When the repo publishes from a tag, this push starts the build, the publish and the release page.
   - Ask whether the user runs them or wants the skill to. Never run one without a clear yes for that action. Commit and tag may share one yes. Ask again, separately, before the push, because it leaves the machine.
   - Stage only the version files and the changelogs this run changed, never `git add -A`. Stop when the tree has other changes and ask.
   - If the user declines, print the commands and stop. Never publish a package or create a release page by hand.
