---
name: project-spec
author: Sanyam Arya
description: Interview the user about a brand new software project, then write docs/Product.md (scope, flows, non-goals, architecture, acceptance criteria) and docs/Brand.md (identity, colour and type tokens, logo, voice) for coding agents. Scripts compute every colour, contrast ratio and type size from one Main colour, and a preview page shows the palette, fonts and logo variants before anything is approved. Use when the user asks to "spec out a new project", "turn this idea into a spec", "write a PRD for my app idea", "interview me about what I want to build", or "create the product and brand docs for a new app". Only for projects with no code yet, not for documenting or extending an existing one.
argument-hint: "[project idea]"
---

# Project spec

Interview the user about a new project, product first and technology second, and write two short files a coding agent can build from. Scripts do every calculation and check, and draw the brand so the user can see it; never work out a colour, contrast ratio or type size by hand.

1. **Check the folder**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/check.mjs folder <project-dir>`.
   - `newProject: false`: say this skill is for new projects, name the code files found, and stop. Continue only if the user says it is an untouched starter template or gives another folder.
   - `existingDocs` not empty: ask whether to replace those files or stop. Never overwrite them without a yes.

2. **Read the idea**
   - Ask for the idea if none was given.
   - Say in a few bullets what is already clear about the product, then name the biggest product unknowns.
   - When the idea names a stack or other technical choice, note it for step 4 and do not discuss it yet.

3. **Define the product**
   - Ask 3 or 4 questions per round, and use the question tool when the harness has one. Give each a concrete recommended answer, so "yes" is enough. When the user is unsure, use that answer and mark it as a default. Skip what is already answered. These rules hold for steps 4 and 5 too.
   - Ask about the product only. Do not ask about, suggest or mention frameworks, databases, hosting or other technology in this step. Where it runs for the user (phone, browser, desktop, terminal) is a product question.
   - Work from the outside in, building each round on the last answers:
     1. **Purpose:** who it is for, the problem, how they solve it today, what success looks like.
     2. **Scope:** what v1 must do, and what is out of v1.
     3. **Flows:** each main flow step by step, from the user's side.
     4. **Specifics:** the rules behind each flow, what information it keeps, who may see or do what, limits, and what happens when something is empty, wrong or fails.
   - Keep going until every v1 flow could be tested from its description. Take as many rounds as that needs, and stop when the answers no longer change the product.
   - Show the product definition: users, problem, flows, rules, non-goals, acceptance criteria and open points. Ask for approval, and revise until the user approves. **Do not start step 4 without that approval**, even when the user's idea was detailed.

4. **Choose the technology**
   - Derive the choices from the approved product. Cover stack, data, auth, integrations, deployment and technical limits, in at most 2 rounds.
   - For a choice that is costly to change later (framework, database, hosting), show 2 or 3 options with a one-line trade-off each, tied to a product requirement, recommendation first. Skip this when the user already chose; ask for the reason only if it is not clear.
   - Check current library versions with a docs tool or the web before recommending them.
   - When an answer changes what the product does, go back to step 3, update the definition and get it approved again.

5. **Define the brand and show it**
   - For a project with no visual interface (CLI, library, API), ask whether a brand file is wanted, recommending no. When not wanted, skip steps 5 and 6 and Brand.md everywhere below.
   - Ask about mission, personality, voice, density, and any colours or fonts the user already has, in at most 2 rounds.
   - Turn the answers into 2 or 3 clearly different directions, or 1 when the user already has a colour and fonts. Each has a Main colour, heading and body fonts, type size and ratio, and corner radius. Choose fonts from Google Fonts so the page can load them.
   - Read `assets/brand-preview.example.json`, write the directions in that format to `brand.json` in a temporary folder (from `mktemp -d`), and use sample text in the project's own voice. Leave `logos` out for now. `scripts/brand.mjs` checks the file, so fix what its messages name.
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/preview.mjs <temp-dir>/brand.json`. When Main is a grey, black or white it exits with a message: ask what colour buttons should be and set `accentHue`.
   - Open the `page` it prints: use the harness's browser tool when there is one, otherwise the system opener (`open`, `xdg-open` or `start`). Give the path too. Say that the page loads its fonts from Google Fonts.
   - Ask the user to look and pick a direction, or say what to change. Mention every item in `warnings`. Edit `brand.json`, run the script again and ask for a reload, until the user approves the colours and typography. Never ask them to approve from hex codes or font names alone.

6. **Design the logo**
   - Ask whether they want a new logo, have one already, or want only the name in the heading font. For the last two, skip the drawing; for an existing logo, ask for its path.
   - Talk about the idea first: what it should suggest, abstract or literal, and what to avoid. Propose 3 concepts in words and let the user choose which to draw.
   - Draw each chosen concept as one SVG symbol beside `brand.json`, following `assets/logo.example.svg`: a square viewBox that the artwork fills with no padding, filled shapes only (no strokes or text), `#000000` for the ink and `#FF0000` for the accent part, holes cut with `fill-rule="evenodd"`. Scripts swap in the real colours.
   - Leave a clear gap between ink and accent shapes, so the symbol still reads when both take one colour and at 16px.
   - Keep only the approved direction in `brand.json`, add the symbols to its `logos` (`label`, `idea`, `file`), and run `preview.mjs` again. For each symbol the page shows every layout with and without the accent colour, then the app icon options on light, dark and Main grounds, also with and without it.
   - Look at the page yourself when a screenshot tool is available, and fix a symbol that is off-centre, broken or unclear at 16px before showing it.
   - Revise until the user has chosen the symbol, the logo with or without the accent, the app icon ground with or without the accent, and the default layout. Record them in `brand.json` as `"accent"` and `"icon"`, in the example's format, and remove the other logos.
   - Say that these are drafts and that nobody has checked them against existing trademarks.

7. **Confirm**
   - List every decision in short bullets, mark the defaults, and list what is still open.
   - Wait for a yes. Apply changes and confirm again if they alter the scope.

8. **Write the files**
   - Read `assets/Product.template.md` and `assets/Brand.template.md`, and keep their `##` headings.
   - Write `docs/Product.md` and `docs/Brand.md`. Replace every `{{...}}`; repeat or delete bullets as needed.
   - Keep decisions explicit: exact versions, field types, font names. Put anything undecided under Open questions with the default to use meanwhile, never as a settled decision.
   - Give each costly choice a row in the Technical decisions table: the choice, why, and what was rejected. When the user chose without comparing, write "User's choice" and "None compared"; never invent a reason or an alternative.
   - Keep product and technical rules in Product.md and visual and voice rules in Brand.md, so an agent can load one alone.
   - Leave the two `tokens` comment lines in Brand.md, then execute `node ${CLAUDE_SKILL_DIR}/scripts/tokens.mjs --main "<hex or H,S,B>" --write <project-dir>/docs/Brand.md` with the approved values. Add `--accent-hue`, `--type-base` and `--type-ratio` when `brand.json` sets them. Never type token values.
   - For an approved new logo, ask whether to set up the `@gentlemans-stack/brand-assets` tool, recommending yes for a web or mobile app. It makes the lockup, wordmark and favicons now, and share cards, launcher icons and React, Flutter or Compose logo code later. Say that it downloads the font files from Google Fonts into `design/fonts` and runs an npm package.
     - **No:** execute `node ${CLAUDE_SKILL_DIR}/scripts/brand-files.mjs <temp-dir>/brand.json <project-dir>`.
     - **Yes:** add `--brand-assets`, plus `--favicons <public-dir>` for a web app, using the public folder of the chosen framework. Then execute `npx -y @gentlemans-stack/brand-assets brand --root=<project-dir>`. Its favicon always sits on the dark mode background, so say so when the user chose another icon ground.
     - When a script says files are already there, ask before passing `--force`.
   - List the logo files in the Logo section of Brand.md. With `brand-assets`, also say there that `docs/brand/mark.svg` and `design/tokens.json` are the sources, and that more outputs are added in `brand.targets.json` once the app exists.

9. **Check and report**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/check.mjs docs <project-dir>` and fix each problem until `ok` is true.
   - Read both files once for contradictions, such as a non-goal that a flow needs, or an acceptance criterion nobody could test.
   - Report the files, the defaults chosen for the user, and the open questions.
   - Do not start building. Suggest a phased plan as the next step (`/phased-plan` when installed).
