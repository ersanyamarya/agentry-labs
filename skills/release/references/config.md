# `.release.json`

An optional file at the repo root. Without it, `release.mjs` detects everything. Create it only after asking the user, the first time a detected default is wrong or a decision has to stick (versioning model, which packages, which checks).

```json
{
  "versioning": "fixed",
  "tagPrefix": "v",
  "packages": ["cli"],
  "ignore": ["examples/**"],
  "checks": ["npm --prefix cli run check", "npm --prefix cli test"],
  "changelog": "cli/CHANGELOG.md"
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `versioning` | `fixed` | `fixed`: one version and one tag (`<tagPrefix>X.Y.Z`) for the whole repo, with every selected version file set to it. `independent`: each package has its own version and tag (`<name>@X.Y.Z`), and `apply` needs `--package <dir>`. |
| `tagPrefix` | `v`, or the prefix existing tags use | Prefix of release tags in fixed mode. |
| `packages` | detected | Manifest files or their folders to bump. It replaces detection: only these are bumped. |
| `ignore` | none | Globs (`*`, `**`) of manifests or folders never to bump. |
| `checks` | none | Shell commands run from the repo root after the edits and before the commit. Any failure stops the release before it commits. |
| `changelog` | `CHANGELOG.md` at the root, else the one next to the single selected package | Changelog path, relative to the root. |

## Detection without config

- **Selected by default**: packages with a real version that are not private (`private: true`, `publish = false`, or the PyPI `Private :: Do Not Upload` classifier), not `0.0.0`, and not in a test, fixture or example folder. A root-level Flutter app (`publish_to: none`) is selected; a nested app inside a larger repo is not.
- **Fallback**: when nothing qualifies, a root manifest with a real version is selected and the plan says so.
- **Versioning decision**: with more than one publishable package and no `versioning` key, `plan` sets `versioning.needsDecision`. Ask the user which model applies, then write the answer to `.release.json`.
