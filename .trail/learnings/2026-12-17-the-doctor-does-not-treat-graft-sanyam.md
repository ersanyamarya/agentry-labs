---
title: "The doctor does not treat graft as an old name for trail, except a hook shim that setup renamed and trail wrote back"
author: Sanyam
date: 2026-12-17
branch: main
cost: { minutes: 85, tokens: 802270 }
id: l-9f2253c1
scope: repo
status: active
replaces: l-c8e9e06e
src: agent
touches:
  - cli/README.md
  - cli/packages/core/src/doctor-rules.ts
  - cli/packages/core/src/fix-rules.ts
  - cli/packages/core/src/test/fix-rules.test.ts
  - cli/src/test/doctor.test.ts
  - ".github/workflows/cli.yml"
  - scripts/setup.sh
  - CLAUDE.md
  - README.md
  - cli/CHANGELOG.md
---

## Decided
The doctor's list of stale names stays empty: trail still ships files and hook matchers under the old graft name, so a general graft to trail rename would point hooks at files that do not exist. The one exception is the user-level hook shim. Setup renames it from graft-hooks.cjs to trail-hooks.cjs, and the doctor rule trail-hooks-reverted flags user hooks that run graft-hooks.cjs only while helpers/trail-hooks.cjs exists. agentry fix points them back at trail-hooks.cjs and drops the copy when the same hook already runs it, so nothing runs twice.

## Tried and ruled out
Keeping the graft to trail pair in the stale-name list and silencing only some findings: too many places use the old name. Reading the list once at module load: the scan tests set the override after import, so the fix rules saw an empty list.

## Watch out
trail init, and the session-start upkeep after a trail upgrade in a repo whose wiring stamp has global true, write graft-hooks.cjs and its hooks back into the user settings. The stamp is <repo>/.trail/cache/.cache/wiring-stamp.json, field opts.global. Do not add graft to renames.json; a machine that never renamed the shim must not be flagged.
In the code: cli/packages/core/src/doctor-rules.ts (trailHooksReverted), cli/packages/core/src/fix-rules.ts (trailHooksReverted), cli/packages/core/src/renames.json (real renames only; AGENTRY_RENAMES overrides it), scripts/setup.sh (renames the shim after trail init and removes it on uninstall).
