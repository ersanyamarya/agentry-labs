# Storage

Research lives in `~/dig-research/`, or in `DIG_RESEARCH_DIR` if set.

```
~/dig-research/
└── <slug>/
    ├── <slug>-summary.md        # the brief you write
    └── <slug>-raw-<source>.md   # collected posts, one file per source
```

A rerun replaces the raw files of the sources it searched and leaves the brief alone. A source that returns nothing has no raw file.

`list` shows each slug with its date, sources and whether it has a brief. `search` matches every word of the query against the slug, brief and raw files.

`delete` and `cleanup` remove only folders that hold their own summary or raw files.
