# Developing agentry

The `agentry` CLI lives in `cli/`. The repo overview is in the [root README](../../README.md).

## Build from source and link

```bash
cd cli
npm install
npm run build    # builds dist/web and bundles dist/bin
npm link         # puts `agentry` on your PATH
agentry --version
```

Without linking, `npm install -g /path/to/agentry-labs/cli` also works.

## Scripts

| Command | What it does |
|---|---|
| `npm run build` | builds the web app (vite) into `dist/web`, then esbuild bundles `src/bin/agentry.ts` and the workspace packages into `dist/bin`; the entry is `dist/bin/agentry.js` |
| `npm test` | builds `dist/` once (globalSetup), then runs vitest for the cli, core, tui and web projects |
| `npm run test:watch` | vitest in watch mode |
| `npm run typecheck` | `tsc` over core, tui, web and the root project, no emit |
| `npm run lint` | `biome lint .` |
| `npm run format` | `biome format --write .` |
| `npm run check` | `biome check .` |
| `npm run pack:check` | builds, packs, checks the unpacked size against the budget in `scripts/pack-check.mjs`, installs the tarball into a temp prefix, runs `--help`, `--version` and `status --json`, and starts `agentry ui` from the install |

## Releasing

A release is a version bump, a changelog entry and a tag. `.github/workflows/release.yml` publishes the package and
then creates the GitHub release from the changelog entry, so the two never drift.

1. Set the new version in `cli/package.json` (and refresh `package-lock.json`: `npm install --package-lock-only`).
2. Add the entry to `cli/CHANGELOG.md`. The `release-prep` skill drafts it from the commits since the last tag and writes it after you confirm.
3. Run the checks: `npm run check && npm run typecheck && npm test && npm run pack:check`.
4. Commit, then tag the commit `v<version>` (annotated, for example `git tag -a v1.0.0 -m "release 1.0.0"`).
5. Push the tag (`git push origin v1.0.0`). The workflow first calls `cli.yml` and `scripts.yml` (Linux only; test macOS, including
   its bash 3.2, on your machine before tagging); the publish job `needs` both, so a tag never publishes before they
   pass. It then checks that the tag equals `v` + the package version and that `cli/CHANGELOG.md` has a `## <version>`
   entry, runs lint, typecheck, tests and `pack:check`, and runs `npm publish --provenance --access public`.
6. After `publish` succeeds, the `github-release` job takes that changelog section, adds a
   `compare/<previous tag>...<tag>` link, and runs `gh release create`. A prerelease part makes the page a
   prerelease; an existing page is refreshed rather than duplicated. The job keeps `contents: write` out of the
   publish job, which keeps the npm OIDC token on `contents: read`.
7. A version with a prerelease part (`1.0.0-rc.1`) publishes to the npm `next` dist-tag, so `latest` stays on the last
   stable release. Anything else publishes to `latest`.

The workflow publishes with npm trusted publishing (OIDC), so there is no token to create, rotate or lose, and provenance is added automatically. One-time setup on npmjs.com: package `@ersanyamarya/agentry-cli` → Settings → Trusted publishing → GitHub Actions, user `ersanyamarya`, repository `agentry-labs`, workflow file `release.yml`, and allow `npm publish`. The workflow needs `id-token: write` (set in the workflow). npm does not check the setup when you save it, so a wrong value only shows up at the first publish, and that first publish must happen within 2 days of saving.
Users can then pin an install with `setup.sh ... --ref v<version>` (see the root README).

## Layout

- `src/bin/agentry.ts`: the command router
- `packages/core/`: the command modules (shelf, catalog, scan, fix and undo, doctor, status, MCP, hook and plugin toggles, rules, backups, tokens, paths, sync and the Copilot and OpenCode share engines), `data.ts` (the facade both UIs call) and `inventory/` (readers for skills, MCP servers, hooks, plugins, Copilot and OpenCode)
- `packages/tui/`: the Ink terminal UI (TSX) behind `agentry tui`
- `packages/web/`: the web UI behind `agentry ui` (TanStack Start, Tailwind, shadcn components) and its local server; `src/contract/` is the typed rpc between them, `src/server/router.ts` implements it over core
- These are npm workspaces; `npm run build` bundles them into the one published package with esbuild
- `src/test/`: tests that spawn the built CLI; each package keeps its own tests in `packages/*/src/test/`; `src/test/helpers/` builds a temp HOME and project
- `docs/`: design docs: `claude-config-sources.md`, `copilot-config-sources.md` and `opencode-support.md` (what each agent reads and where) and `web-ui-design.md`
