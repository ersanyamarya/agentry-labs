---
title: "Research through the browser must not rely on Reddit's JSON search or page selectors written from memory"
author: Sanyam
date: 2027-01-01
branch: main
cost: { minutes: 2, tokens: 89207 }
id: l-b3e383a6
scope: repo
status: active
src: agent
touches:
  - skills/dig/scripts/collect.mjs
  - skills/dig/references/sources.md
---

## Decided
Check every source in a real browser before trusting the research skill's URLs or selectors (checked 2027-01-01 through Ardia, one query).

## Tried and ruled out
- Reddit's JSON search URL: answers with a "blocked by network security" page. The normal HTML search page loads.
- The selectors listed for Reddit, X and DuckDuckGo match nothing. X search shows posts as plain article elements, without data-testid.

## Watch out
Static validation and the script tests pass while all of this is broken; the collect script only writes URL files.

In the code: skills/dig/scripts/collect.mjs, skills/dig/references/sources.md. Working: Reddit `[data-testid="search-post-unit"]`, X `main article`, YouTube `ytd-video-renderer`, DuckDuckGo `article[data-testid="result"]`.
