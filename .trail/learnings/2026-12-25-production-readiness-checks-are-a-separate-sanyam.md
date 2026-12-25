---
title: "Production readiness checks are a separate audit from legal compliance, and facts are listed before judging"
author: Sanyam
date: 2026-12-25
branch: main
cost: { minutes: 1, tokens: 1233 }
id: l-9b58ca3a
scope: repo
status: active
src: agent
touches:
  - skills/production-readiness-audit/scripts/report.mjs
---

## Decided
- Engineering readiness has its own audit skill, apart from the legal compliance audit, so a missing cache never reads as a legal failure.
- The agent lists every route, query and screen before judging, because without that it passed a delete route with no owner check.
- A script sets severity, order and totals, because agents re-rated severities and dropped checks.
## Tried and ruled out
- Only adding more wording to the checks: results still varied between runs.
## Watch out
- It was tested on two very small apps, so expect misses on a real codebase.
In the code: `skills/production-readiness-audit/scripts/report.mjs`
