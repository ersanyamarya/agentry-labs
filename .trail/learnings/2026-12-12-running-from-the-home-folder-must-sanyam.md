---
title: "Running from the home folder must not count user config as project config, and tests must not depend on temp path length"
author: Sanyam
date: 2026-12-12
branch: release-1.0-readiness
cost: { minutes: 48, tokens: 721542 }
id: l-f3d2a296
scope: repo
status: active
src: agent
touches:
  - cli/packages/core/src/inventory/common.ts
  - cli/src/test/tui-layout.test.ts
---

## Decided
- A folder whose .claude is the user's own Claude config folder (the home folder) has no project settings. Doctor and the readers skip it as a project, so user skills, hooks and servers are no longer counted twice (false dup-skill-name, copilot-dup-hook and copilot-untrusted-hooks warnings).
- A test that needs a long path builds its own long temp folder instead of relying on the machine's temp folder.

## Tried and ruled out
- Setting TMPDIR back with `process.env.TMPDIR = saved` when it was unset: it becomes the string "undefined" and every later mkdtemp fails on CI. Delete the variable instead.

## Watch out
- The middle-ellipsis test passed on a Mac (long /private/var/folders temp path) and failed on CI (short /tmp path). Any test whose output depends on path length needs a fixture path of known length.
- In the code: cli/packages/core/src/inventory/common.ts (projectDirs, isUserClaudeDir), inventory/mcp.ts, inventory/copilot.ts (copilotHookFiles claudeDir argument), cli/src/test/tui-layout.test.ts.
