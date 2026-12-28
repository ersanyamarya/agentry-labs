# Terminal apps

Driver `vhs`, on `terminal` devices. VHS types the `open` command into a terminal of a fixed size, presses keys, and takes pictures and video. There is no harness to copy and no code goes into the app.

## Set up

1. VHS 2 or newer is needed (`vhs --version`). **Ask** before `brew install vhs`.
2. Find how the app is started, where it reads its data (home folder, config variables, project folder), and which keys reach each screen (its help screen or key handling code).
3. Write a launch script in the project, for example `capture/demo.sh`, that builds made-up data and starts the app.
4. Text in `waitFor` is the only target. There is no `tap`.

## Launch script

```sh
#!/bin/sh
# Starts the app on made-up data, for stack-capture. Run from the project root.
set -eu
demo="$HOME/demo"            # HOME is an empty folder that each job gets
mkdir -p "$demo"
printf 'Groceries\nMilk, eggs\n' > "$demo/notes.txt"
export APP_DATA_DIR="$demo"  # whatever the app reads
exec your-app
```

- **Stop at the first failure.** Keep `set -e`, and never build the folder path with a pipe (`dir="$(setup | tail -1)"`): a pipe hides the failure, the path comes out empty, and the app opens on the real folder.
- **A path the app shows** is in the picture. When the temporary `HOME` path is too long, use a fixed folder of the script's own under `/tmp` and empty it at the start.
- **Git in the setup:** a new repository that is cloned right away can break while git tidies it in the background. Export `GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=gc.auto GIT_CONFIG_VALUE_0=0 GIT_CONFIG_KEY_1=maintenance.auto GIT_CONFIG_VALUE_1=false`.
- **Version managers:** a `mise` or `asdf` shim may refuse to run under an empty `HOME`. Read the job's output, and call the real program or set the manager's trust variable. **Ask** first.
- **Network:** nothing blocks it here. Point every address the app uses at localhost, and empty any token variable.

## capture.yaml to start from

```yaml
version: 1
app: <name>
driver: vhs
demo:
  method: storage
  wipesAppData: false
devices:
  term: { kind: terminal, size: [120, 30] } # columns, rows
screens:
  - name: home
    open: sh capture/demo.sh
    steps:
      - waitFor: { text: Ready, timeoutMs: 60000 }
  - name: settings
    open: sh capture/demo.sh
    steps:
      - waitFor: { text: Ready, timeoutMs: 60000 }
      - press: tab
      - press: enter
      - waitFor: { text: Theme colour }
journeys:
  - name: browse
    steps:
      - open: sh capture/demo.sh
      - waitFor: { text: Ready, timeoutMs: 60000 } # not filmed
      - wait: 1000
      - press: down
      - wait: 1000
    outputs:
      - { profile: readme-gif, device: term, theme: dark }
profiles:
  readme-gif: { extends: gif, width: 1200 } # the gif preset is 480 wide, too small for text
```

- **`Ready` stands for your app's own text.** Both themes are captured unless `themes` says otherwise.
- **A `waitFor` must be able to fail.** Use text that only the wanted screen shows, not a menu label that is always there.
- **Size:** rows the app leaves empty stay empty in the picture. Lower the row count until the bottom is filled, then check that the layout did not change.
- **Keys:** `enter`, `escape`, `tab`, arrows, `space`, `pageup`, `pagedown`, `backspace`, `delete`, single characters and `ctrl-` letters work. `home`, `end`, F-keys and most other modified keys are refused by `check`.

## Look at the results

- Colours are there. A picture in one colour means the app decided not to use them: check which variable turns them off.
- The project, user and folder names on screen are the made-up ones. Nothing from the real machine.
- Each picture is the screen its name says, in both themes.
