---
title: "Research through the browser must not rely on Reddit's JSON search or page selectors written from memory"
author: Sanyam
date: 2027-01-01
branch: main
cost: { minutes: 15, tokens: 53995 }
id: l-2d64645a
scope: repo
status: active
replaces: l-b3e383a6
src: agent
touches:
  - skills/dig/scripts/collect.mjs
---

## Decided
The research skill collects posts itself through Ardia, and its URLs and selectors are only trusted after a run in a real browser. The model writes the brief; the script never does, so a rerun cannot overwrite it.

## Tried and ruled out
- Reddit's JSON search URL: answers with a "blocked by network security" page. The HTML search page works.
- Selectors written from memory matched nothing on Reddit, X and DuckDuckGo.
- X post dates from a time element: search results had none, so the date comes from the post id.

## Watch out
The script tests use a fake browser, so they stay green when a site changes its markup. A source reporting "no results on the page" means check the selectors live.

In the code: skills/dig/scripts/collect.mjs (EXTRACT), scripts/test/dig-collect.test.mjs.
