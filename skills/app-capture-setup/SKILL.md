---
name: app-capture-setup
author: Sanyam Arya
description: Set up repeatable screenshots and user-journey videos of an app from one capture.yaml, on made-up demo data, using stack-capture (@gentlemans-stack/capture). Finds the project's apps and stacks, agrees the demo data, screens and videos with the user, writes the demo code and harness, and runs the first capture. Use when the user asks to "set up screenshots for this app", "record a demo video of my app", "set up capture.yaml", "add an App Store preview video", "put my screenshots in a device frame", "add a screen or journey to the capture", or "screenshot my app with fake data". Flutter, Rust GPUI, web apps, browser extensions, terminal apps, VS Code extensions and native iOS, Android and macOS apps are ready made; other stacks need their own harness. Captures the running app and can frame the pictures; composing social cards, banners or store artwork is image-artifact-setup.
argument-hint: "[app-folder]"
---

# App capture setup

Leave the project with a `capture.yaml`, a demo mode and a passing capture. After that, `stack-capture run` needs no AI. The tool starts demo services, runs the app, checks every picture and video, and keeps the last good output when a check fails.

Each **Ask** below is a stop: wait for the answer. One answer covers one decision. Ask before every install, dependency change or download, and never commit unless asked.

## Short paths

When the app already has a `capture.yaml`:

- **A new screen or journey:** read the file, add the item, run `check`, then `run --only=<name>`, then step 9.
- **Frames around pictures already captured:** follow Frames.
- **A new video format:** add one entry to the journey's `outputs` (`app-store-iphone`, `app-store-mac`, `web-clip`, `gif`), or a `profiles` entry that `extends` one. Two outputs of a journey cannot share a profile. Run `check`, then `run --only=<journey>`.

## Setup

1. **Find the tool.** Use the first that works, and tell the user which:
   - `stack-capture` already installed in the project (`node_modules/.bin/stack-capture`)
   - a local checkout of gentlemans-stack, if the user has one: `node <checkout>/tools/capture/src/cli.ts`
   - the published package: `npm view @gentlemans-stack/capture version`, then run it at that pinned version with `npx -y -p @gentlemans-stack/capture@<version> stack-capture`

   With none, stop and say so. Needs Node, and `ffmpeg` and `ffprobe` for videos. Web apps and extensions also need Chromium, terminal apps need VHS, and native iOS and Android apps need Maestro (see the stack reference), and VS Code extensions need VS Code.

2. **Find the apps.** Execute `node ${CLAUDE_SKILL_DIR}/scripts/detect-surfaces.mjs <project-root>`. It reads manifests only, so confirm data signs in the code and ignore archived or internal apps. **Ask** which apps matter.
   - `driver: flutter`: read `references/stack-flutter.md`.
   - `driver: "harness"` with stack `gpui`: read `references/stack-gpui.md`.
   - `driver: "harness"` with stack `swift-macos`: read `references/stack-macos.md`.
   - `driver: "playwright"` with stack `web` or `browser-extension`: read `references/stack-web.md`. A `static-site` or no surface, where a script in `package.json` serves a page a browser can open, is a web app too.
   - `driver: "vscode"`: read `references/stack-vscode.md`.
   - `driver: "vhs"`: read `references/stack-tui.md`. A command-line program with a full-screen view that the script did not list (a `tui` subcommand, for one) is a terminal app too.
   - `driver: "maestro"` with stack `swift-ios` or `react-native`: read `references/stack-ios.md`.
   - `driver: "maestro"` with stack `android`: read `references/stack-android.md`.
   - Nothing listed: the script reads manifests only, so a single script file is missed. Read the README, classify the app by hand and use the matching reference.
   - `driver: null`: there is no ready harness. Say so plainly. Offer the `harness` driver: the project writes a program that speaks the protocol (the package's `examples/harness` is the smallest one; section 6 of the spec at github.com/ersanyamarya/gentlemans-stack, `tools/capture/SPEC.md`, defines it). **Ask** whether that work is wanted before starting.

3. **Demo data method.** Read `references/demo-data.md`. **Ask**: recommend `storage`, `backend` or `fakes`, give the reason, and name anything that will be cleared.

4. **Story.** **Ask**: show the made-up names, entries and amounts as a short list.

5. **Screens and devices.** Read the app's routes or pages and list each with one line. **Ask** which screens, in what order, on which devices and themes. Leave out screens that are not ready to ship.

6. **Videos.** **Ask** where they will be used (App Store, website, README, elsewhere) and propose a journey for each as numbered steps. No video is a valid answer.

7. **Write it.** Put `capture.yaml` in the app's folder, then the demo code, then the harness (each stack reference has a `capture.yaml` to start from) copied from the package's `harnesses/` folder (in the checkout: `tools/capture/harnesses/`; from npm, install the package into a `mktemp` folder and copy from there). `driver: playwright`, `vhs` and `maestro` have no harness to copy: skip that part. Add the output folder (default `dist/<app>`) to `.gitignore`. Change nothing a normal build would show.

8. **Check.** Run `stack-capture check --root <project-root>`, fix every problem, and run the project's own analyzer or compiler on the new code. **Ask** the user to boot simulators or grant permissions; never boot one.

9. **Capture and look.** Run `stack-capture run --root <project-root>`; it can exit silently on success, so read `<output>/captures/index.json`. Then look at the results with the user:
   - open every picture: right screen, made-up data only, nothing clipped, no dialog or loading state
   - for each video, pull a few frames (`ffmpeg -i <video> -vf fps=2 <temp-folder>/%02d.png`) and watch it once: a video passes the checks as soon as anything moves
   - fix what is wrong and run `--only=<name>`

10. **Frames.** Offer to put the pictures in device or window frames, and follow Frames if wanted.

11. **Report.** List the command to run again, the files added or changed, the outputs, what was skipped or could not be verified, and that nothing was committed.

## Frames

`capture` saves bare pictures. `brand-assets frame` (version 1.4.0 or later) puts them on a transparent background inside a frame, and needs no brand config. **Ask** first when it has to be downloaded.

- Run `npx -y -p @gentlemans-stack/brand-assets@<version> brand-assets frame <output>/captures`, with the version from `npm view @gentlemans-stack/brand-assets version`, or `brand-assets frame` when the project already has it. It needs Playwright's Chromium.
- It picks a frame for each picture from `captures/index.json` and writes `<output>/framed/`. `--frame=<name>` forces one (`--help` lists them), and is required for a single picture file.
- A picture that already has its own window is skipped, which is expected for some Mac captures.
- Open the framed pictures before reporting them.

## Failures

Read the message before changing code: it names the file key, target or command. A target that is not found means its name in the app or a missing wait, never a reason to remove the step. A run whose checks fail keeps its pictures in `<output>/rejected/`; a run that stops at a step writes none.
