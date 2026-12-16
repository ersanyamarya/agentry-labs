---
title: "OpenCode gets the i-have-adhd always-on rules as a synthetic message, because a system block never reaches the model"
author: Sanyam
date: 2026-12-16
branch: main
cost: { minutes: 33, tokens: 208941 }
id: l-ceb67631
scope: repo
status: active
src: agent
touches:
  - CLAUDE.md
  - README.md
  - global/opencode/plugins/agentry-adhd/index.js
  - global/opencode/plugins/agentry-adhd/package.json
  - scripts/test/apply-global-opencode.test.mjs
  - scripts/test/opencode-adhd-plugin.test.mjs
  - global/opencode/plugins/agentry-trail/index.js
---

## Decided
The agentry-adhd plugin sends the upstream i-have-adhd ruleset once per session as a synthetic message after the first prompt, while the always-on flag file exists. It reads upstream's SKILL.md from OpenCode's package cache, so it follows upstream updates.

## Tried and ruled out
Relying on the upstream plugin's own always-on hook: it pushes a system block that is dropped, so a clean session answered NONE when asked for the ADHD MODE ACTIVE text. The agentry-trail plugin hit the same problem earlier.

## Watch out
- Asking the model to quote the injected text gives false NONE answers; check the hook with a debug log of the hook call and the synthetic call result instead.
- A project opencode.json with enabled:false for a global MCP server did not remove it in OpenCode 2.5.1 (tested with a partial and a full entry), so per-project MCP off is not available there.
In the code: global/opencode/plugins/agentry-adhd/index.js, scripts/test/opencode-adhd-plugin.test.mjs, global/opencode/plugins/agentry-trail/index.js (same synthetic pattern).
