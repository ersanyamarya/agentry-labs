---
name: run-act
author: Sanyam Arya
description: Run a repo's GitHub Actions jobs on this machine with nektos/act before pushing, and report only what failed. Lists every job with a verdict first, refuses jobs that publish, deploy or push, keeps .env files and secrets out, and tells a real failure from a difference between act and GitHub. Use when the user asks to "run the CI locally", "test the workflow before I push", "use act", "why does this GitHub Action fail", "check the release workflow without releasing", or when act cannot find Docker or a tool.
argument-hint: "[workflow.yml] [job]"
---

# Run act

Run GitHub Actions jobs in local containers with `act` (docs: https://nektosact.com/). The script finds Docker, judges the jobs, runs one and condenses the log. The model reads unclear jobs and explains failures.

1. **List the jobs**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/act.mjs jobs` from the repo root, or add `--dir <repo>`.
   - When act is missing or Docker is not running, say so and stop. Ask before installing or starting either.
   - Read the verdicts. Each covers everything act would run for that job: its `needs`, local reusable workflows and local actions.

     | Verdict | Meaning | Action |
     |---|---|---|
     | `ok` | No sign of a change outside the container | Run it |
     | `review` | Uses a secret, write access or a third-party action | Read the job first (step 2) |
     | `publishes` | Publishes, deploys, pushes or edits something online | Never run it, here or with plain `act` |
     | `cannot-run` | Needs macOS, Windows or a self-hosted runner | Name the local command that does the same check |

2. **Choose what to run**
   - Use the job the user named. Otherwise pick the `ok` jobs that cover the changed files, and say which ones are left out.
   - Read the steps of every chosen job, `ok` ones too: a script it calls (`npm run x`, `make x`) can publish without the workflow showing it.
   - Look in those steps for tools act's image may lack, such as `shellcheck`, and plan `--with` for them. `ok` says nothing about tools.
   - A job that only calls another workflow (`uses: ./.github/workflows/x.yml`) runs under the name of the workflow that calls it. Skip it when the called jobs already ran on their own.
   - Add `--reviewed` to a `review` job only after reading it and finding nothing that changes an outside system. Otherwise ask the user.
   - Never run plain `act` or `act <event>` without a job. That starts every workflow for the event, a release included.

3. **Run one job**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/act.mjs run <workflow.yml> <job>`. Allow 10 minutes or run it in the background: the first run also downloads an image of over 1 GB.
   - Run it as it is, without a pipe or a redirect: the output is already short, it ends with `PASSED` or `FAILED`, and the full log goes to the temp folder. Exit code: 0 passed, 1 failed, 2 refused or not set up.
   - Tell the user that act tests the files on disk, uncommitted changes included, and leaves out ignored files.
   - Add a flag only when the job needs it:
     - `--with <package,package>`: Debian packages that GitHub's runner has and act's image lacks. It builds a local image once and reuses it.
     - `--event <name>` and `--matrix <key:value>`: another trigger than the workflow's own, which the script picks by itself, or one entry of a matrix.
     - `--docker`: gives the job the Docker socket, which means control over this machine's Docker. Ask the user first.
     - `--secrets`: lets act load `.env`, `.secrets`, `.vars`, `.input` and secrets set in an actrc file. Ask the user first, and never print a value.

4. **Explain a failure**
   - Read `references/act-vs-github.md` and compare the failed step with it before blaming the code.
   - Run the failed command outside act when it is safe. Passing there and failing in act points to the container.
   - Change one thing, then run again. Never edit a workflow or a test only to make act pass; tell the user what differs instead.

5. **Report**
   - Give each job with passed, failed or not run, and its time. Quote the error line of a failure and name the cause: the code, the workflow, or act.
   - List the steps marked `not run` and the jobs left out. They are not checked.
   - For a refused job, name the checks inside it that nothing else ran, such as a tag that must match the version or a package size check. Offer to run the harmless ones by hand.
   - Say that a pass in act is strong evidence, not proof, that GitHub passes.
