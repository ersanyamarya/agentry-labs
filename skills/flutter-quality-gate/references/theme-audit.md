# Theme audit

Report first. Change nothing until the user approves.

1. Find the theme source of truth (the app's `ThemeData`, theme extensions, design tokens) and note which tokens exist for colors, radii, spacing, typography and component themes.
2. Search widget code outside the theme files for:
   - colors: `Color(`, `Colors.`, hex values
   - spacing and sizes: literal `EdgeInsets`, `SizedBox`, `gap`, `iconSize`, border widths
   - radii: `BorderRadius` / `Radius` literals
   - typography: local `TextStyle`, `fontSize`, `fontWeight`, `letterSpacing`
   - decoration: `BoxDecoration`, `InputDecoration`, borders, shadows, button styles that bypass the theme
   - repeated visual patterns that should be one shared widget or component theme
3. Label each finding `theme-token` (move to the theme), `local-exception` (may be intentional) or `design-choice` (fine, worth documenting).
4. Report by file: location, what was found, recommended fix, confidence. Then ask whether to apply.
5. If approved, fix conservatively with `Theme.of(context)` and the app's own theme accessors, keep the look unchanged, and run the checks in SKILL.md.
