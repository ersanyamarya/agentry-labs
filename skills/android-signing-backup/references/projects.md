# How the script finds the signing files

| | Native Android | Flutter |
|---|---|---|
| Recognised by | `settings.gradle` or `settings.gradle.kts` in the project folder | `pubspec.yaml` with `sdk: flutter`, plus `android/` |
| Android folder | the project folder | `android/` |
| Default passwords file | `keystore.properties` | `key.properties` |

Flutter is checked first.

- **App module:** the `build.gradle(.kts)` that sets `applicationId`. With several, pass `--module`.
- **Passwords file:** the `.properties` file named in the app module's build file (`local`, `gradle` and `version` are skipped). The default name applies only when the build file names none.
- **Key:** the `storeFile` value. A relative path is looked up in the app module first, or in the Android folder first when the build file uses `rootProject.file` for `storeFile`.
- **Required entries:** `storeFile`, `storePassword`, `keyAlias`, `keyPassword`.

## Restore location

1. `--key-dir DIR` when given.
2. The original `storeFile` path when it is relative, or absolute with a writable folder.
3. `~/keys/` otherwise, for a backup from another computer or user.

When the location changes, the script updates only the `storeFile` line.

## When it does not fit

- **Applied build script or convention plugin sets `applicationId`:** pass `--module`.
- **Different entry names, or passwords in environment variables or CI secrets:** not supported. Explain this and list what to back up by hand.
- **No signing set up yet:** `check` reports the passwords file as missing. Offer `create`.
- **`keytool` not found:** the script continues with a warning and the key stays untested. Set `JAVA_HOME`, or install a JDK with the user's agreement.

## Wiring a new key into the build

`create` writes the files but never edits build files. When it warns that the build does not read the passwords file, show the user this change to the app module's build file and apply it after a yes. Match the file's language (Kotlin or Groovy) and use the default passwords file name from the table above.

1. Load the file: `rootProject.file("<name>.properties")` into a `java.util.Properties`, only when it exists, so debug builds work without it.
2. Add a `release` signing config that reads `storeFile` (through `file(...)`), `storePassword`, `keyAlias` and `keyPassword`.
3. Point the `release` build type at it. Flutter's template uses the debug key there; replace that line.
4. Build a release and confirm that its certificate matches the fingerprint from `check` (`apksigner verify --print-certs`).
