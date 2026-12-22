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

## No roster

Keep the tier labels `SMALL`, `MID`, `LARGE` in the Model column, put the intended mapping at the top of the plan, and
check with `--models "SMALL,MID,LARGE"`. Portable, but the plan does not pin exact IDs.

## Choosing the roster

- The coordinator should run on `mid`; keep its model fixed for the session, because prompt caches are per model.
- Do not put a model in `small` that cannot edit code reliably. A failed cheap task costs more than the price gap.
- If the harness offers only one model, use it for all three tiers and say so in the plan.
- If the user names models for only some tiers, fill the rest from the examples above and show the full roster in the
  plan before writing tasks.
