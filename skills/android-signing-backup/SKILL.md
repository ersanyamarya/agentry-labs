---
name: android-signing-backup
author: Sanyam Arya
description: Create, back up and restore the release signing key and passwords of a native Android or Flutter Android project. Detects the project type and installs a standalone scripts/signing.sh with check, create, backup, restore and help commands. Use when the user asks to "create a signing key", "make a new keystore", "back up my signing key", "restore the keystore", "save my key.properties", "set up signing on a new computer", "where is my signing key", or worries about losing an Android upload or release key.
argument-hint: "[check | create | backup | restore <zip>]"
---

# Android signing backup

Give a project one shell script that creates, tests, backs up and restores its release signing key. `assets/signing.sh` does all the exact work: project type, file locations, key test, zip, safe restore. The model installs it, settles what it cannot decide, and reports.

Never print, read into the chat, or pass on a command line the contents of a `.properties` signing file. The script reports paths and the certificate fingerprint only.

1. **Look at the project (read-only)**
   - When the project already has `scripts/signing.sh`, use it. Otherwise execute `bash ${CLAUDE_SKILL_DIR}/assets/signing.sh check --project <project-root>`.
   - In a monorepo, pass the app's own folder, the one with `pubspec.yaml` or `settings.gradle(.kts)`.
   - Exit code 1 means something needs attention, not that the script broke. Read `references/projects.md` when the detection looks wrong or the script stops with an error.
   - Stop and explain when the project is neither native Android nor Flutter. iOS certificates are not covered.

2. **Install the script**
   - Tell the user it adds `scripts/signing.sh` and ask first, unless they asked for the script. Show the difference before replacing an existing `scripts/signing.sh`.
   - Copy `${CLAUDE_SKILL_DIR}/assets/signing.sh` to `<project-root>/scripts/signing.sh` and make it executable. It holds no secrets and can be committed.
   - Add `/signing-backup/` to the project's `.gitignore`, plus any file `check` says git does not ignore. When a signing file is already tracked, stop and tell the user: the key may be exposed in the history, and removing it from the index does not fix that.

3. **Create, back up or restore**
   - Create: ask for the name, and for the optional email, city, state and country. Say that these are public in every APK and permanent, and never fill in an email the user did not give for this. Execute `scripts/signing.sh create --name ... [--email ...] [--city ...] [--state ...] [--country XX]`. It makes the password itself and backs the key up.
   - When a key already exists, ask whether the app was ever published or uploaded to a store. Published: do not replace it, because updates would stop installing. Not published: get a clear yes, then add `--force`.
   - When create warns that the build does not read the passwords file, read the wiring section of `references/projects.md`.
   - Backup: execute `scripts/signing.sh backup`. It refuses when the key does not open or git could commit a file.
   - Restore: execute `scripts/signing.sh restore [zip]`. When it reports files that differ, show the user which ones and get a clear yes before running it again with `--force`.
   - Never commit, upload or send the zip anywhere.

4. **Verify and report**
   - Execute `scripts/signing.sh check` and `git status --short`; no key, password file or zip may appear in the second.
   - Report the zip path, the certificate fingerprint and what changed in the project.
   - Remind the user that the zip has no password and that a copy on the same disk is not a backup, so it belongs in a password manager or on a USB stick.
