---
name: production-readiness-audit
author: Sanyam Arya
description: Audit an app's engineering readiness for production in five groups (Fast, Looks good, Secure, Scalable, Reliable), such as N+1 queries, pagination, layout shifts, empty states, password hashing, SQL injection, input validation and XSS, rate limiting, job queues, timeouts, backups and tracing. Picks the checks that apply to the app, gives each a Pass, Fail, Can't verify or Not applicable verdict with file evidence, and reports fixes by severity without changing code. Use when the user asks "is my app production ready", "audit before launch", "will this scale", "check performance, security and reliability", or pastes a list of best practices to check against their app. For legal or privacy compliance use compliance-audit instead.
argument-hint: "[project-dir] [fast|looks-good|secure|scalable|reliable]"
---

# Production readiness audit

Judge an app against 33 engineering checks, only where they fit. A small app does not need every one: "Not applicable" is a good result, not a gap.

1. **Understand the app**
   - Read the manifests, entry points, routes, data layer, auth and deployment files. Detect the stack from them; assume nothing.
   - Settle on the tags that hold: `every`, `web-ui`, `mobile-ui`, `api`, `database`, `accounts`, `background-work`, `multi-instance`, `production`.
   - Ask the user in one message only for what code cannot show and that changes the tags: is it live or about to be, expected load, and whether it runs or will run more than one instance.

2. **Pick the checks**
   - Read `references/checks.md`. Keep each check whose "Applies" tags and condition hold. If the user named a group, keep that group only.
   - State the tags and the number of checks that apply.

3. **List the facts before judging**
   - Run `mktemp -d` once and use the path it prints, in full, for every file of this audit; shell variables may not survive between commands, and nothing goes into the project.
   - Write `inventory.md` there, with a file and line for each entry, for whichever exist:
     - every route: method, path, identity check, and for a record ID, whether the query restricts it to the owner or role
     - every list query or list response, and its limit
     - every outbound call (database, HTTP, third party) and its timeout
     - session, cookie and password settings, including library defaults for unset options
     - every write that charges, sends or orders, and what stops a repeat
     - screens: inputs that trigger requests, fixed widths, images, and loading, empty and error handling
   - Read the whole of each file that handles requests or renders a screen; a search alone misses what is absent.

4. **Judge each check**
   - Judge from the inventory and the code. One bad entry fails the check, however many others are fine.
   - Judge the outcome, not the tool: a different library that achieves it passes.
   - Give one verdict:
     - **Fail** or **Pass**, with a file and line, config value or measurement.
     - **Not applicable** only when the check's "Applies" line is false; say which part. A small dataset or low traffic today does not make a growing list or a public endpoint Not applicable.
     - **Can't verify** only when the answer lives outside the code. A problem visible in the source is a Fail even if it could also be measured.
   - Never fail a check only because a technology is absent. Fail it when the problem it solves is present.
   - Backups, monitoring, alerts, compression, edge rate limits and rollback often live in a hosting platform: when the repo shows nothing either way, the verdict is **Can't verify**, with what to look at.
   - For page speed or layout shifts with a URL available, measure with a Lighthouse skill or tool if one exists. Do not install anything unasked.

5. **Challenge the verdicts**
   - Hand the project path, `references/checks.md`, the inventory and the verdicts to a fresh subagent on the most capable model available, with this task: "Try to prove each verdict wrong by reading the code, Pass and Not applicable first. For every verdict, say uphold or change, with the file and line read." A reply that does not cover every verdict is not a challenge: redo it, or do the separate pass.
   - Without subagents, do this as a separate pass, reopening the code for each verdict.
   - Check each proposed change against the code before taking it.

6. **Report**
   - In the same temp folder, never in the project, write `verdicts.tsv`: one tab-separated line per check, `ID`, verdict, evidence or reason, and the concrete fix for a Fail. Include every check, Not applicable ones too.
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/report.mjs <tmp>/verdicts.tsv > <tmp>/report.md`, adding `--group <name>` when only one group was asked for. It rejects missing or malformed verdicts; fix those and run it again.
   - Show the report as generated: it takes severity, order and totals from `references/checks.md`.
   - Add what needs an answer from the user, and state that a code review is not a load test, penetration test or restore test.

7. **Ask before changing anything**
   - Propose fixes and wait for approval. Never edit code, rotate keys, run migrations or load-test a live system unasked. If a secret is exposed, tell the user to rotate it.
