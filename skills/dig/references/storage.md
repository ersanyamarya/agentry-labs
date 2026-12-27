# Storage and Library Search for dig

## Brief Storage Format

Each research run saves files to `${DIG_RESEARCH_DIR}` (defaults to `~/dig-research/`):

### Raw Source Files
- `${slug}-raw-${source}.md` - Per-source research configuration and extracted data
- Example: `python-search-raw-reddit.md`

### Summary File
- `${slug}-summary.md` - Synthesized brief with top posts, citations, and summary

### Library Search

#### `/dig search my library <query>`
Searches previously saved briefs for topics matching the query.

**How it works:**
1. Indexes all `${slug}-summary.md` files in the memory directory
2. Uses simple text matching on the topic and key terms
3. Returns: list of matching briefs with topic, date, and source attribution

**Example:**
```
/dig search my library "MCP servers"
```
Returns any previous research on MCP servers with links to the original briefs.

#### Library Index Format
Each summary file follows this structure for searchability:
```
# Dig Research Brief: "topic"

**Research topic:** topic
**Sources researched:** Reddit, X, YouTube, Web

**Saved to:** ~/Documents/Last30Days/

## Source configurations:
- Reddit: ...
- X: ...

## Next steps:
...
```

## Commands

### List saved research
```
/dig list my library
```
Lists all saved briefs with topics and dates.

### Search by source
```
/dig search my library --source reddit "topic"
```
Searches only Reddit-saved briefs.

### Delete research
```
/dig delete my library <slug>
```
Removes a specific research brief from the library (prompts for confirmation).
