# VS Code extensions (`driver: vscode`)

The installed VS Code runs with an empty profile, only the extension under development and a fresh copy of a made-up workspace. The user's settings, extensions, Keychain and git identity are not used. Its window shows on screen; say so before the first run. There is no harness and no code in the extension.

## What to write

1. Build the extension with its own script; the file in `package.json` `main` must exist. Do not change the build.
2. A workspace folder such as `capture/<project-name>/` with made-up files. Its name shows in the Explorer.
3. A fake for every service the extension calls, started as a `demo.services` entry, and the setting that points the extension at it. Requests are **not** intercepted: an extension with no such setting would call the real service. **Ask** before adding a setting to the extension, and leave that screen out if refused.
4. `capture.yaml`. Keep `capture/**` and `capture.yaml` out of the package (`.vscodeignore`) and the output folder (`out/capture` here; `dist/` is often the extension's build folder) out of git.

`setup` and the extension work on a throwaway copy of the workspace folder, never on the folder in the project. Pictures are twice the window size.

```yaml
version: 1
app: my-extension
driver: vscode
output: out/capture
vscode:
  extension: .
  workspace: capture/packing-list
  setup: git init -q && git add -A && git commit -qm "Add the packing list"
  settings:
    my-extension.serverUrl: http://127.0.0.1:43117
demo:
  method: backend        # fakes, with no services, for an extension that calls nothing
  wipesAppData: false
  services:
    - command: node capture/fake-server.mjs
      ready: { log: ready }
      ports: [43117]
profiles:
  clip: { extends: web-clip, width: 1920 }   # web-clip alone is 720 wide, too small to read VS Code
themes: [light, dark]
devices:
  window: { kind: browser, size: [1280, 800] }
  stage: { kind: browser, size: [960, 540] }   # filmed at 1920x1080
screens:
  - name: source-control
    open: "Source Control: Focus on Changes View"
    devices: [window]
    steps:
      - waitFor: { label: My Command }          # a view title button's label is its command title
journeys:
  - name: tour
    steps:
      - open: "Source Control: Focus on Changes View"
      - wait: 1500
      - tap: { label: My Command }
      - waitFor: { text: "the last line the fake returns" }
      - wait: 4000                 # long enough for a progress notification to leave
    outputs:
      - { profile: clip, device: stage, theme: dark }
```

## Commands and targets

- `open` is a command's title exactly as the command palette lists it, `Category: Title` when `contributes.commands` has a `category`. `/` is the window as it starts. A second `open` step runs a command in the same window, for an input box or quick pick.
- Titles of VS Code's own commands change between versions. A wrong one fails with `no command "…" in the command palette`.
- Read `package.json` `contributes` for the commands, menus and views, and the source for the text of each input box.
- Git screens need `setup` to commit, then change a file and `git add` it.
- A picture taken right after `open` can be too early: add a `waitFor`.
- Show the feature where the user meets it (the view with its button), not only the input box it opens.

## Secrets and accounts

A setting whose name looks like a secret is refused, and no key is ever stored. A feature that needs a signed-in account (Copilot and other `vscode.lm` models) cannot be shown: use the extension's other provider or leave it out, and say so.
