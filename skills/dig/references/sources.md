# Sources

Each source keeps at most 20 items from the last 30 days.

| Source | Search | Minimum | What you get |
|---|---|---|---|
| `reddit` | reddit.com search, relevance, past month | 5 upvotes | title, link, score, date, top 3 comments of the 3 highest posts |
| `x` | x.com search, Top tab, `since:` and `min_faves:` | 10 likes | post text, link, likes, author, date (from the post id) |
| `youtube` | results filtered to this month | 500 views | title, link, views, channel, age |
| `web` | DuckDuckGo, past month | none | title, link, snippet. No dates or engagement, so check the page before you call it recent |

Reddit's `search.json` is blocked in the browser; the script uses the normal search page.

## When a source returns nothing

Sites change their markup. Open the search URL with `ardia browse` and compare it with the selectors in `scripts/collect.mjs` (`EXTRACT`):

- a login or block page: the user has to sign in through Ardia
- posts on screen but "no results on the page": the selectors are out of date
- "none passed the date and engagement filters": the topic has little recent activity
