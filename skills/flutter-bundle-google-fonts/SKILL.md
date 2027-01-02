---
name: flutter-bundle-google-fonts
author: Sanyam Arya
description: Replaces the google_fonts package in a Flutter app with fonts bundled in the app, using the gentlemans-stack flutter-bundle-fonts script to scan usages, download static TTFs and verify. Use when the user asks to "remove google_fonts", "bundle fonts", "stop downloading fonts at runtime", "make fonts work offline", or wants Google Fonts to ship inside the app.
argument-hint: "[app]"
---

# Bundle Google Fonts into a Flutter app

The stack's `bundle-fonts` script does the scan, download and verify; this skill covers the judgment and the Dart/pubspec edits. Run from the repo root; `[app]` is the folder under `apps/` (default: `defaultApp` in `gentlemans-stack.config.json`). Below, `bundle-fonts` means `pnpm exec stack-scripts flutter-bundle-fonts` in a project made from the stack, or `node scripts/flutter/bundle-fonts.mjs` in the stack repo. With neither, say so and stop.

**Design tokens first.** A stack project defines every typeface in its `tokens.json`, with the font files beside it (`ui-libs/design-tokens/fonts/` in the stack), and `pnpm nx run design-tokens:generate` copies them into each app and overwrites `assets/fonts/LICENSES.txt`. When the project has design tokens, recommend adding the family there and regenerating, then do only the scan, rewrite and verify steps. Download into the app only if the user wants that, and tell them the next generate drops the added license text.

1. **Scan**
   - `bundle-fonts scan <app>`. Read `families` (dir, weights, italic, `unresolvedWeights`), `textThemeCalls`, `dynamicUsages`, `otherFilesMentioning`.
   - Ask the user before continuing when `dynamicUsages` has `getFont` or `getTextTheme`: the family names come from runtime values.
   - Read the app's `CLAUDE.md` for comment, logging and localization rules that affect the edits.

2. **Settle the weights**
   - Read `references/rewrite-rules.md` section "Weights the scan cannot see". Resolve every unresolved weight and every `.copyWith(fontWeight: ...)` by reading call sites. Tell the user families, weights and rough size (130 KB to 650 KB per file) before downloading.

3. **Download**
   - Per family: `bundle-fonts fetch <app> --family <dir> --weights <w,w> [--italic]`. It writes `apps/<app>/assets/fonts/` and `LICENSES.txt` and prints the `pubspecFontsBlock`.
   - Exit code 2 means a variable-only family needs `fonttools`; ask the user, then re-run with `--allow-install`. Never fetch fonts from anywhere but Google Fonts; stop and ask when a family is not there. `--dry-run` prints the plan without downloading.

4. **Rewrite**
   - Apply `references/rewrite-rules.md` (Dart call sites and imports, pubspec `fonts:` block, license asset, license registration in `main()`, docs). Change only what the scan reported.

5. **Verify**
   - `flutter pub get`, then `pnpm nx run <app>:format`, `:analyze`, `:test`. Then `bundle-fonts verify <app>` must exit 0 (`remainingReferences: 0`, no `missingAssets`).
   - Never launch the app unless asked; say text appearance is unchecked.

6. **Report**
   - Families and weights bundled, files added with total size, files edited, verify result, what stays unverified (on-device rendering, weights to confirm). Do not commit unless asked.
