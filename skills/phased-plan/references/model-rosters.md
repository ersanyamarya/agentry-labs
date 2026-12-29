# Model rosters

A roster maps the three tiers to concrete model IDs. Ask once, then use the same strings in the plan's Model column
and in `check-plan.mjs --models`.

| Tier | Meaning |
|---|---|
| `small` | Cheapest model that can follow a fully specified row. |
| `mid` | Normal implementation; also the coordinator's model. |
| `large` | Strongest model available; planning, specs, security and hard-to-undo writes. |

The IDs below are examples, not guarantees. Use what the harness actually offers on this machine; run its model list
command when unsure.

## Claude Code

| Tier | Example ID |
|---|---|
| small | `haiku` |
| mid | `sonnet` |
| large | `opus` |

The aliases track the current version. `claude --model <alias>` and the Agent tool's `model` field accept them.

## OpenCode

Model IDs are `provider/model`, optionally with `#variant`, exactly as `opencode models` prints them.

| Tier | Example ID |
|---|---|
| small | `claude-agent/haiku` |
| mid | `claude-agent/sonnet` |
| large | `claude-agent/opus` |

The `claude-agent` provider uses the same aliases as Claude Code and tracks the current version. The `subagent` tool takes the same string in its `model` parameter. For a non-Anthropic roster, use whatever `opencode models` lists.

## GitHub Copilot

Use the model names the Copilot CLI accepts on this machine; check its model picker or `--help`, because the names
change more often than the tiers. Keep the same three-tier split.

## Optional worker pools

Pools add capacity beside the three tiers. Offer one only when it is detected, and use it only when the user accepts it
for this plan. `model-choice.md` says which rows fit and what happens when a pool fails.

### Antigravity CLI (`agy`): in-between rows

- **Detect:** `agy` is on PATH and `agy usage --json` reports a weekly `remaining_fraction` of 0.25 or more. The 25%
  cutoff is a starting guess; adjust it once the real cost per row is known.
- **IDs:** use what `agy models` prints, at `low` or `medium` effort only, such as `gemini-helium-low` or
  `gemini-4-hydrogen-medium`. `high` and `xhigh` drain the weekly quota.
- **Run,** from the repo root and in the background when batched:
  `agy -p "<brief>" --model gemini-helium-low --mode accept-edits --print-timeout 10m </dev/null`

### Free pool: trivial rows

A router over free model tiers. Example: [FreeLLMAPI](https://github.com/tashfeenahmed/freellmapi) set up as an OpenCode
provider, with the ID `freellmapi/auto:coder`; the provider and profile names depend on the user's setup.

- **Detect:** the ID is in the harness's model list or config (OpenCode: `provider` in `opencode.json`). Being listed
  does not prove it is reliable.
- **Privacy:** briefs and file contents go to third-party providers that may keep them or train on them.
- **Serial:** one row at a time, because free tiers limit bursts. It may overlap other pools' rows in a batch.
- **Run:** as a normal subagent, with absolute file paths in the brief.

### Mixed rosters

Pass every ID in the Model column to `check-plan.mjs --models`, with the `large` model last. Example:
`--models "freellmapi/auto:coder,claude-agent/haiku,gemini-helium-low,claude-agent/sonnet,claude-agent/opus"
--serial "freellmapi/auto:coder"`.

## No roster

Keep the tier labels `SMALL`, `MID`, `LARGE` in the Model column, put the intended mapping at the top of the plan, and
check with `--models "SMALL,MID,LARGE"`. Portable, but the plan does not pin exact IDs.

## Choosing the roster

- The coordinator should run on `mid`; keep its model fixed for the session, because prompt caches are per model.
- Do not put a model in `small` that cannot edit code reliably. A failed cheap task costs more than the price gap.
- If the harness offers only one model, use it for all three tiers and say so in the plan.
- If the user names models for only some tiers, fill the rest from the examples above and show the full roster in the
  plan before writing tasks.
