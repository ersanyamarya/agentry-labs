# Choosing a tier per task

Pick the cheapest tier that does the task well. Tiers, cheapest first: `small`, `mid`, `large`. The roster maps each
tier to a concrete model for the harness in use (see `model-rosters.md`); the guidance below is about the work, not
about a model family.

## Small tier

The task is mechanical and fully specified by its row:

- Config and manifest files with known fields (`package.json` scripts, a `bin` entry, CI matrix entries).
- Thin wrappers, renames, moving code without changing behaviour, deleting a deprecated path.
- Docs that describe what already shipped: README sections, help text copied from the implementation, changelog.
- Small flags on an existing command (`--dry-run`, `--all`) where the pattern already exists nearby.
- Fixture or test cases that follow an existing test's pattern.

## Mid tier, the default

Normal implementation that needs reading code and making local design choices:

- New commands, modules, readers, parsers, UI screens and their tests.
- Bug fixes with a known cause.
- Rule or check implementations once their spec exists.
- Integrations with a documented API.

## Large tier, only with a stated reason

Use it only when a mistake is costly **and** hard to catch in review. Write the reason into the plan's
"How to use this plan" section; a large-tier row without a reason is a plan defect. Typical reasons:

- **Spec other tasks build on:** researching and writing down facts that must be verified (file formats, precedence
  rules, protocol behaviour), where an error silently spreads into every later task.
- **Writes that are hard to undo:** code that edits user files, data or many repos at once (fix engines, migrations).
- **Security-sensitive handling:** secrets, auth, permission boundaries.
- **Cross-cutting design** that several later phases depend on and that would be expensive to redo.

Not reasons on their own: "it's long", "it's important", "it has many steps", UI structure, defining a data shape,
or writing explanatory text. Those are mid tier.

## Optional pools

Only when the user accepted the pool for this plan. Without it, the row goes to the fallback in the last column.

| Row | Goes to | If that fails or is unavailable |
|---|---|---|
| Trivial: one file, fully specified, wrong output is obvious | Free pool | `small`, after up to 4 attempts |
| Mechanical, but not trivial | `small` | `mid` |
| In-between: too hard for `small`, overkill for `mid`, self-contained | `agy` at `low` or `medium` effort | `mid` |
| Tied to other files, or needs design choices | `mid` | `large`, with a stated reason |
| Large tier | `large` | Stop and ask the user |

- In-between examples: a bounded parser or module with a clear contract, or a change that needs a lot of reading but
  few decisions.
- `agy` never takes trivial, mechanical or large rows. The free pool never takes anything above trivial.
