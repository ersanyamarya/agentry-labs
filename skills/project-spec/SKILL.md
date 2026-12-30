---
name: project-spec
author: Sanyam Arya
description: Interview the user about a brand new software project, then write docs/Product.md (scope, flows, non-goals, architecture, acceptance criteria) and docs/Brand.md (identity, colour and type tokens, voice) for coding agents. Scripts compute every colour, contrast ratio and type size from one Main colour. Use when the user asks to "spec out a new project", "turn this idea into a spec", "write a PRD for my app idea", "interview me about what I want to build", or "create the product and brand docs for a new app". Only for projects with no code yet, not for documenting or extending an existing one.
argument-hint: "[project idea]"
---

# Project spec

Interview the user about a new project and write two short files a coding agent can build from. Scripts do every calculation and check; never work out a colour, contrast ratio or type size by hand.

1. **Check the folder**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/check.mjs folder <project-dir>`.
   - `newProject: false`: say this skill is for new projects, name the code files found, and stop. Continue only if the user says it is an untouched starter template or gives another folder.
   - `existingDocs` not empty: ask whether to replace those files or stop. Never overwrite them without a yes.

2. **Read the idea**
   - Ask for the idea if none was given.
   - Say in a few bullets what is already clear, then name the biggest unknowns.

3. **Interview**
   - Ask 3 or 4 questions per round, for at most 4 rounds. Use the question tool when the harness has one.
   - Skip what the user already answered. When nothing is unclear, go to step 4.
   - Give each question a concrete recommended answer, so "yes" is enough. When the user is unsure, use that answer and mark it as a default.
   - For a choice that is costly to change later (framework, database, hosting), show 2 or 3 options with a one-line trade-off each, recommendation first. Skip this when the user already chose; ask for the reason only if it is not clear.
   - Cover the areas in this order:
     1. **Product:** target user, problem, main v1 flows, what is out of v1.
     2. **Technical:** stack, data, auth, integrations, deployment, limits, failure cases.
     3. **Brand:** mission, personality, voice, fonts, density, and a Main colour or a mood to pick one from.
   - For a project with no visual interface (CLI, library, API), ask whether a brand file is wanted, recommending no. When not wanted, skip Brand.md everywhere below.
   - Check current library versions with a docs tool or the web before recommending them.

4. **Preview the colours**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/tokens.mjs --main "<hex or H,S,B>"`. Add `--type-base` and `--type-ratio` when the user wants larger or tighter type.
   - It exits with a message when Main is a grey, black or white: ask what colour buttons should be, then pass `--accent-hue <0-360>`.
   - Show Main, Accent, Light and Dark as hex, plus every item in `warnings`. Offer another Main if the user dislikes the Accent, since the Accent follows from it.

5. **Confirm**
   - List every decision in short bullets, mark the defaults, and list what is still open.
   - Wait for a yes. Apply changes and confirm again if they alter the scope.

6. **Write the files**
   - Read `assets/Product.template.md` and `assets/Brand.template.md`, and keep their `##` headings.
   - Write `docs/Product.md` and `docs/Brand.md`. Replace every `{{...}}`; repeat or delete bullets as needed.
   - Keep decisions explicit: exact versions, field types, font names. Put anything undecided under Open questions with the default to use meanwhile, never as a settled decision.
   - Give each costly choice a row in the Technical decisions table: the choice, why, and what was rejected. When the user chose without comparing, write "User's choice" and "None compared"; never invent a reason or an alternative.
   - Keep product and technical rules in Product.md and visual and voice rules in Brand.md, so an agent can load one alone.
   - Leave the two `tokens` comment lines in Brand.md, then execute `tokens.mjs` again with the confirmed options plus `--write <project-dir>/docs/Brand.md`. Never type token values.

7. **Check and report**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/check.mjs docs <project-dir>` and fix each problem until `ok` is true.
   - Read both files once for contradictions, such as a non-goal that a flow needs, or an acceptance criterion nobody could test.
   - Report the files, the defaults chosen for the user, and the open questions.
   - Do not start building. Suggest a phased plan as the next step (`/phased-plan` when installed).
