---
name: dig
description: Research any topic across Reddit, X/Twitter, YouTube, and the web for what people are actually discussing in the last 30 days. Use when the user asks "/dig <topic>" or "/dig <topic> --sources <list>".
argument-hint: "[topic]"
---

# Dig

Research any topic across Reddit, X/Twitter, YouTube, and the web for what people are actually discussing in the last 30 days. Produces a structured brief with top community comments, posts, and citations.

## Output

- A concise summary of recent conversations across multiple sources
- Top community comments and posts (10+ likes/upvotes) grouped by topic
- Links to original sources and a library search for previous research
- Configurable source priority (Reddit → X → YouTube → Web fallback)

## When to Use

- The user asks "/dig <topic>" to research a new topic
- The user asks "/dig <topic> --sources reddit,x" to limit sources
- The user wants to search previous research in the library

## Rules That Always Apply

- Never commit real API keys, browser cookies, auth tokens, or .env contents
- Keep every claim. Never change facts, numbers, or scope from the original sources
- Leave code blocks, inline code, URLs, commands, and quoted material untouched
- Economy of language: Cut any word that can be cut. Never use a long word where a short one will do, and never use foreign phrases, jargon, or scientific terms if an everyday English equivalent exists
- Active agency: Never use the passive voice where the active can be used. Make the actor explicit
- Concrete clarity: Avoid cliches, tired metaphors, and canned figurative language seen repeatedly in print
- Use straight quotes (" and '), never curly quotes
- Use no em dashes and no spaced en dashes. Use a period or comma instead, not parentheses
- Use colons only to introduce a list or example, never as a lead-in ("The result: ...")
- Use sentence case for headings. Keep emojis and decorative bold out of headings, bullets, and body text
- Return text that is already clean unchanged
- Source hygiene: Always surface which sources provided data, and which were opted out. If a source required API keys or cookies and none were available, surface that transparently

## Workflow

1. Resolve mode and input
   - Execute "/dig <topic> [--sources <comma-separated-list>]" to start research
   - Default sources (if none specified): Reddit, X, YouTube, Web (in priority order)
   - If user specifies --sources, only use those sources (for example --sources reddit,web)
   - For file inputs, read the file and use its content as the topic; ask audience/format only when the register is unclear and a person can answer. Otherwise infer the register from the draft

2. Collect sources
   - Execute "node ${CLAUDE_SKILL_DIR}/scripts/collect.mjs <topic> [--sources <comma-separated-list>]"
   - This script uses the browse MCP tool to research across the selected sources
   - Results are saved to ${DIG_RESEARCH_DIR} (defaults to ~/dig-research/)
   - Each source run produces a raw .md file with the topic slug and timestamp

3. Apply judgment
   - Read references/sources.md for source-specific configuration (selectors, priority)
   - Read references/storage.md for how briefs are stored and searched
   - The model reviews each source's output, filters out low-engagement posts, and synthesizes a brief

4. Verify and report
   - Re-run "node ${CLAUDE_SKILL_DIR}/scripts/collect.mjs <topic> --review" to review and refine the output
   - Repeat step 3 until the model confirms the brief is clean and comprehensive
   - Report the final brief in markdown with source attribution, or offer "/dig search library <query>" to search previous research

## Reuse

- Search library: "/dig search library <query>" finds previous research on the same or similar topics
- Re-run with different sources: "/dig <topic> --sources reddit,instagram" tries a different source mix
- The skill stores briefs as JSON in the last30days format for compatibility
- Cleanup old research: "/dig cleanup --all --yes" removes all stored research projects from dig-research/

## Directory Structure

Each research project gets its own subdirectory inside ~/dig-research/:

```
~/dig-research/
├── <topic-slug>/
│   ├── <topic-slug>-summary.md          # Synthesized brief
│   ├── <topic-slug>-raw-reddit.md       # Reddit source config
│   ├── <topic-slug>-raw-x.md            # X/Twitter source config
│   ├── <topic-slug>-raw-youtube.md      # YouTube source config
│   └── <topic-slug>-raw-web.md          # Web source config
```
