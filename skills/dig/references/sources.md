# Source Configuration for dig

## Source Priority (default order)
1. **Reddit** - r/all, subreddit-specific searches, sorted by new (last 30 days)
2. **X/Twitter** - Search tweets, sorted by latest, filtered to top posts (10+ engagements)
3. **YouTube** - Video results, sorted by relevance/upload date, filtered to recent uploads
4. **Web** - DuckDuckGo search, filtered to recent pages, top community discussions

## Per-Source Configuration

### Reddit
- **Search query**: `r/all` or specific subreddit if topic is narrow
- **Sort**: new (last 30 days) 
- **Engagement floor**: minimum 5 upvotes for a post to be included
- **Comments**: top comments per thread (up to 3 per thread)
- **CSS selectors** (for model-aided extraction):
  - Posts: `.Post`
  - Title: `.Post-title` or `.title`
  - Score: `.Score` or `.score`
  - Comments: `.Comment`
  - Comment score: `.Comment-score`

### X/Twitter
- **Search query**: General topic search
- **Sort**: latest
- **Engagement floor**: minimum 10 likes/retweets for a post
- **Posts**: max 20 per search
- **CSS selectors** (for model-aided extraction):
  - Posts: `[data-testid="tweet"]`
  - Text: `[data-testid="tweetText"]`
  - Likes: `[data-testid="like"]`
  - Retweets: `[data-testid="retweet"]`

### YouTube
- **Search query**: Topic search
- **Sort**: relevance or date uploaded
- **Views floor**: minimum 500 views for a video to be included
- **Results**: max 15 per search
- **CSS selectors** (for model-aided extraction):
  - Videos: `.ytd-video-renderer`
  - Title: `#video-title`
  - Views: `.view-count`
  - Channel: `.ytd-channel-name`

### Web (DuckDuckGo)
- **Search query**: Topic search
- **Time filter**: Past month (if available)
- **Results**: max 20 per search
- **CSS selectors** (for model-aided extraction):
  - Results: `.result`
  - Title: `.result__a`
  - Snippet: `.result__snippet`

## Storage Format

Each source run produces:
- `${slug}-raw-${source}.md` - Raw research config + results
- `${slug}-summary.md` - Synthesized brief (model-generated)

All files are stored under `${LAST30DAYS_MEMORY_DIR}/` (defaults to `~/Documents/Last30Days/`).
