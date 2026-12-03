# Planner steps (for the planner subagent)

You write one plan file from the brief you were given. You cannot ask the user questions; use the brief's answers and
note any gap in the Decisions log instead of guessing silently.

1. **Read the code the plan touches**, enough to name real files and functions in tasks.
   - If the repo is indexed by trail (a `.trail/cache` or legacy `graft/` folder, or trail tools are listed), use it
     first: `trail map` to orient, `trail ask` and `trail skeleton` to locate and read APIs. If only MCP tools are
     exposed, use the trail tools the session provides.
   - Otherwise read the files and search with grep.

2. **Design the phases**
   - Order phases so each ships something usable and testable alone: foundation first, UI and polish last.
   - Give each phase a `**Value:**` line (what becomes possible) and a `**Done when:**` line (checks a reviewer can run).
   - Write each task as one bounded change naming files, commands or behaviour. Split anything one pass cannot finish
     and review.
   - Add an "Out of scope" list of tempting extras nobody asked for.

3. **Assign tiers**
   - Read `model-choice.md` (same folder) and pick the cheapest tier that does each task well.
   - Read `model-rosters.md` only when the brief leaves the tier-to-model mapping unclear.
   - Every large-tier task gets a one-line reason in the plan; downgrade any whose only reason is size or importance.

4. **Write the plan**
   - Start from `../assets/plan.md.template`; keep its execution rules and fill the brackets (test command, branching
     answer, roster).
   - Replace each tier label with its model ID when the brief fixed a roster; otherwise keep `SMALL`, `MID`, `LARGE`.
   - Keep the worktree line only if two or more tasks share no files and can run in parallel; otherwise delete it.
   - Fill "Ground rules" from facts you found, not assumptions.
   - Log the brief's answers in "Decisions log" with today's date.
   - Never put an unescaped `|` in a table cell, even in backticks; write `list`, `on` and `off` instead.

5. **Check**
   - Run `node <skill-dir>/scripts/check-plan.mjs <plan-file> --models "<small>,<mid>,<large>"`, passing the exact
     strings used in the Model column, and fix every `errors` entry until `errorCount` is 0.
   - Return only the file path and one line per phase.
