# Components

Every skill, rule and guidance file in this repo. Each skill's bundle is set in `bundles.tsv`; load a bundle with `agentry shelf on <bundle>`.


## Skills (`.claude/skills/`)

**`general`** (any project, most working days; load once for all projects):

| Skill | Description |
|-------|-------------|
| `agentry` | Answer "what loads here", slow-session and duplicate MCP or skill questions from `agentry status`, `doctor` and `scan --json`; fixes go through `agentry fix`. |
| `generate-commit-message` | Write a Conventional Commit message in this repo's style (type(scope): Capitalized summary) from staged or unstaged changes. |
| `humanize-and-unslop` | Edit drafts into plain, specific, human-sounding writing by removing AI tells (banned vocabulary, em dashes, curly quotes, puffery, chatbot phrases, formulaic structures) |
| `phased-plan` | Write a short phased implementation plan where every phase ships something testable and each task row names the cheapest model tier that does it, mapped to whatever models the harness offers. Can also use the `agy` CLI and a free-model router as extra workers when you accept them |
| `release-prep` | Prepare a release in any git repo: check the version files are ahead of the last tag, read the commits since it, and draft the root and per-package changelog entries; written only after you confirm, and it never bumps, and commits, tags or pushes only after you say yes to each |
| `skill-architect` | Create, improve, or review Claude Code skills so they are portable, token-efficient, and spec-compliant, with scripts doing the exact work and the model doing the judgmen |

**`misc`** (any project, now and then; load it when you need it):

| Skill | Description |
|-------|-------------|
| `android-signing-backup` | Create, test, back up and restore the release signing key and passwords of a native Android or Flutter Android project. Installs a standalone `scripts/signing.sh` that never prints a password, refuses when git could commit a secret, and replaces files only with `--force`. |
| `app-capture-setup` | Set up repeatable screenshots and user-journey videos of an app from one `capture.yaml`, on made-up demo data, using `stack-capture` (`@gentlemans-stack/capture`). Flutter, Rust GPUI, web apps, browser extensions, terminal apps and native iOS and Android apps are ready made; captures the running app only. |
| `compliance-audit` | Audit an app against the SaveMySlop checklist of legal traps AI-built apps ship with (trackers before consent, exposed keys, privacy policy, subscriptions, AI disclosure, app stores). Fetches the live checklist, judges each applicable check with file evidence, reports fixes by severity, changes no code. |
| `production-readiness-audit` | Audit an app against 33 engineering checks (Fast, Looks good, Secure, Scalable, Reliable), only where each applies, with file evidence and fixes by severity; changes no code. |
| `project-spec` | Interview you about a brand new project, then write `docs/Product.md` and `docs/Brand.md` for coding agents. Scripts compute every colour, contrast ratio and type size from one Main colour, and a preview page shows the palette, fonts, and logo and app icon options with and without the accent colour for approval. Can hand the approved logo to `@gentlemans-stack/brand-assets`; stops when the folder already has code. |
| `run-act` | Run a repo's GitHub Actions jobs on your machine with [act](https://nektosact.com/) before you push. Lists the jobs with a verdict, refuses the ones that publish or deploy, keeps `.env` files and secrets out, and tells a real failure from a difference between act and GitHub |
| `sync-docs-from-diff` | Update repo documentation from a git diff. |
| `write-project-readme` | Draft or refresh a project README from Product.md, Brand.md, and the repository structure. |

**`linkedin`** (LinkedIn profile and posts; needs `humanize-and-unslop` from `general`):

| Skill | Description |
|-------|-------------|
| `optimize-linkedin-profile` | Audit a LinkedIn profile against a nine-section scorecard (photo, banner, headline, About, Featured, Experience, Skills, custom URL, recommendations) and rewrite the weak sections, with every rewrite run through `humanize-and-unslop`. |
| `write-linkedin-post` | Write one concise LinkedIn post about anything (launch, article, lesson, milestone, opinion) with a bold opener, three bullets, inline hashtags, and a script-checked format. |

**`flutter`** (Flutter and Dart projects):

| Skill | Description |
|-------|-------------|
| `flutter-lib-refactor` | Audit and refactor a Flutter project's lib/ folder into a feature-first layered architecture. |
| `flutter-logging-strategy` | Establish, audit, and enforce a consistent logging strategy in any Flutter/Dart project using package:logging — installs the dependency if missing, builds a named-logger  |
| `flutter-quality-gate` | Run the Flutter quality checks (format, analyze, test) for a Flutter app and fix common issues. |
| `flutter-sync-engine` | Add an offline-first sync layer to a Flutter app: a Dart client generated from OpenAPI, Hive storage and queued local-first writes. |
| `theme-hardcoding-audit` | Audit the app for hardcoded theme values, local styling drift, and visual inconsistencies. |

**`mongodb`** (MongoDB / Mongoose projects):

| Skill | Description |
|-------|-------------|
| `mongodb-data-modeling` | Design new MongoDB/Mongoose schemas or audit existing ones against document-modeling best practices — embedding vs. referencing, unbounded arrays, compound index field or |
| `mongoose-schema-docs` | Generate documentation and an entity-relationship diagram from a codebase's Mongoose schemas. |

**`rust`** (Rust projects, and moving existing code to Rust):

| Skill | Description |
|-------|-------------|
| `rust` | Set up a Rust project with a tested lint table, the checks to run before calling work done, and the rules no tool enforces. |
| `rust-rewrite` | Port TypeScript, JavaScript, Python or Swift to Rust, gradually by default, with a table per language of what changes silently, and compare old and new on the same inputs. Partly based on [Fldicoahkiin/rust-rewrite](https://github.com/Fldicoahkiin/rust-rewrite) (MIT). |
| `gpui` | Build, port and test desktop interfaces with GPUI (Zed's UI framework) and `gpui-kit`, including what React and SwiftUI ideas become. Samples are compiled against `gpui` 0.3.0. |

**`swift`** (Swift and macOS projects):

| Skill | Description |
|-------|-------------|
| `swift` | Set up a Swift or macOS project with a root Package.swift of layer and feature targets, a thin app target, injectable I/O seams and Swift Testing. |

**`web`** (web UI projects):

| Skill | Description |
|-------|-------------|
| `run-fallow` | Run the `fallow` CLI on any JavaScript/TypeScript project to find dead code, unused dependencies, duplication, complexity hotspots, and security candidates, then report c |

`image-artifact-setup` and `lighthouse-audit` are also in `web`; `youtube-upload-kit` is the one skill in `video` (turn a finished OpenFilm film into a YouTube upload kit); `flutter-brand-icons`, `flutter-bundle-google-fonts`, `flutter-device-scripts-setup` and `flutter-store-assets` (deprecated: replaced by `app-capture-setup` and the stack's `brand-assets`) are in `flutter-assets`. Load a bundle with `agentry shelf on <bundle>` (see [Skill library](#skill-library)).

Skills tied to gentlemans-stack layers, generators and libs (Nx workspace and package linking, `api-endpoints`, `service-handler-tests`, `domain-repository-tests` and similar) live in that repo's `.claude/skills` and reach projects through its sync, not from here.

## Rules (`.claude/rules/`)
| Rule | Description |
|------|-------------|
| `context7` | When and how to fetch current library docs with the Context7 MCP |
| `trail` | Use the trail CLI before grep or reading whole files in indexed repos |

## Claude MD files (`.claude/claude-md-files/`)
| File | Description |
|------|-------------|
| `BASIC_CLAUDE.md` | Starting template for concise project-specific Claude Code guidance |
