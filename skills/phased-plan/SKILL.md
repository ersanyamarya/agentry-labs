---
name: phased-plan
author: Sanyam Arya
description: Write a phased implementation plan as a Markdown file in the project. A strong subagent designs it. Every phase delivers testable value, each phase has a task table (checkbox, task, model), each task names the cheapest model tier that does it, and the plan says how to run it in the current harness. Works with any model roster (Claude Code, OpenCode, Copilot, or another provider) because the three tiers map to whatever models the session offers. Use when the user asks to "make a plan in phases", "write an implementation plan", "plan this so I can execute it from another session", "break this into phases with models", or wants work split across model tiers.
argument-hint: "[what to build] [--file docs/<name>-plan.md] [--models <small,mid,large>]"
---

# Phased plan

The session (any model) asks the questions; a strong subagent designs and writes the plan file; the session checks it.
A subagent cannot ask the user anything, so all questions happen first, in the session.

Models are chosen by **tier**, not by a hardcoded family: `small`, `mid`, `large`. The roster in step 2 maps each tier
to a concrete model ID for the harness in use, so the same skill works in Claude Code, OpenCode, Copilot or another
provider.

1. **Orient lightly**
   - Read `CLAUDE.md` / `AGENTS.md`, the README, the package manifest and the top-level layout for the runtime, test
     command, conventions and where docs live. Leave deep code reading to the subagent.
   - Detect optional worker pools (see `references/model-rosters.md`); never spend a model call on it:
     - `agy`: if it is on PATH, run `agy usage --json` and read the weekly `remaining_fraction`.
     - Free pool: a free-model router this harness can use as a subagent model, such as `freellmapi/auto:coder`. Look in
       the harness's model list or config.
   - Reuse facts already settled in the conversation; do not re-ask them.

2. **Ask once, before delegating**
   - One round, up to four questions, recommended option first, only what changes the plan: scope boundary, open
     technology choices, how the result ships, names.
   - Also ask, unless already answered:
     - Roster, always the user's choice: which model fills `small`, `mid` and `large`, plus each detected pool.
       Default: the cheapest capable model, the normal implementation model, and the strongest model this harness
       offers. Read `references/model-rosters.md` for provider examples.
       - Recommend `agy` for in-between rows when its weekly quota is 25% or more; otherwise say why not.
       - Offer the free pool for trivial rows. Say in the question that it sends code to third-party providers that may
         keep it; recommend "no" when the repo is private, belongs to a client, or its status is unclear.
       - Do not mention a pool that was not detected.
     - Branching: one branch per phase (recommended; squash-merged into the default branch when its checks pass), one
       branch for the whole plan, or the current branch.
     - File path (default `docs/<name>-plan.md`; create `docs/` only with consent).
   - If the user declines to pick a roster, keep the tier labels `SMALL`, `MID`, `LARGE` in the task table and
     record the default mapping at the top of the plan.
   - Never create a branch or worktree without that answer.

3. **Delegate the plan to the large tier**
   - A plan of one or two phases may be written inline instead; skip the subagent then.
   - Start one general-purpose subagent with the large-tier model. Use the harness's subagent call with a model
     parameter: the Agent tool's `model` in Claude Code, `subagent` with `provider/model` in OpenCode, or the
     equivalent elsewhere. If the harness cannot choose a model per subagent, write the plan inline.
   - Its brief must stand alone, since it sees none of this conversation. Include:
     - The user's goal in their words, the step 2 answers, and the facts from step 1 (test command, conventions).
     - The file path and the full roster with exact model IDs (or the tier labels): the three tiers plus only the pools
       the user accepted.
     - "Follow `${CLAUDE_SKILL_DIR}/references/planner-steps.md`, using `${CLAUDE_SKILL_DIR}/references/model-choice.md`,
       `${CLAUDE_SKILL_DIR}/references/model-rosters.md` and `${CLAUDE_SKILL_DIR}/assets/plan.md.template`." Pass the
       resolved absolute paths, not the variable.
   - The subagent writes the file and returns only the path and a one-line summary per phase.

4. **Check and report**
   - Run `node ${CLAUDE_SKILL_DIR}/scripts/check-plan.mjs <plan-file> --models "<small>,<mid>,<large>"`, passing every
     exact string used in the Model column, cheapest first and the priciest last (for a mixed roster, list all IDs,
     e.g. `freellmapi/auto:coder,claude-agent/haiku,gemini-helium-low,claude-agent/sonnet,claude-agent/opus`). On
     errors, send them back to the subagent or fix them inline; repeat until `errorCount` is 0.
   - If the plan uses a free pool, add `--serial "<free pool ID>"` so two of its rows cannot share a batch.
   - Confirm each row in `priciestModelRows` has its reason in the plan.
   - Report the path, one line per phase, task count per tier, and large-tier tasks with reasons. Offer to commit only
     the plan file.
