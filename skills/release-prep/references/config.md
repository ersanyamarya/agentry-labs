# `.release.json`

An optional file at the repo root. Without it, `prep.mjs` detects everything. It exists for the cases where a detected default is wrong or a choice has to stick for the next run. Create it only after the user agrees.

```json
{
  "tagPrefix": "v",
  "packages": ["cli"],
  "ignore": ["examples/**"],
  "changelog": "CHANGELOG.md"
}
```

| Key | Default | Meaning |
| --- | --- | --- |
| `tagPrefix` | `v`, or the prefix existing tags use (an empty prefix is detected too) | Prefix of release tags. |
| `packages` | detected | Manifest files or their folders that carry the version and get a changelog. It replaces detection: only these count. |
| `ignore` | none | Globs (`*`, `**`) of manifests or folders that never count. |
| `changelog` | `CHANGELOG.md` at the root, when it exists | Path of the root changelog. A package's own changelog is always `<package folder>/CHANGELOG.md`. |

Versioning is always fixed: one version for the repo and every package in it, tracked by one tag (`<tagPrefix>X.Y.Z`). The script has no per-package versions.

## Detection without config

- **Counted**: packages with a real version that are not private (`private: true`, `publish = false`, or the PyPI `Private :: Do Not Upload` classifier), not `0.0.0`, and not in a test, fixture or example folder. A root-level Flutter app (`publish_to: none`) counts; a nested app inside a larger repo does not.
- **Fallback**: when nothing qualifies, a root manifest with a real version counts, and `unsure` says so.
- **Nothing counts**: `version.verdict` is `no-version-file` and `unsure` says why. Ask the user which package carries the version, and offer a `packages` entry.
