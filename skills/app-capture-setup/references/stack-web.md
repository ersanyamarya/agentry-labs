# Web apps and browser extensions

Driver `playwright`, on `browser` devices. A real browser loads the app at `playwright.baseUrl`, or an unpacked extension folder at `playwright.extension`. There is no harness to copy: the browser runs the app itself. Journeys are filmed from the browser page.

## Set up

1. Pick the mode: a web app (`playwright.baseUrl`) or an extension (`playwright.extension`, the BUILT folder). An extension needs a background service worker.
2. Extension only: build it with the project's own build script, so the built folder has a `manifest.json`. Do not change the build.
3. Browser: the tool needs Chromium. If it is missing, it says `npx playwright-core install chromium`. **Ask** before running that install.
4. Write the seed script (below) in the project, for example `capture/seed.js`. It must be inside the project root.
5. Add the services the app needs (dev server, backend) under `demo.services`, and point the app at local addresses only.

## capture.yaml to start from: web app

```yaml
version: 1
app: <name>
driver: playwright
playwright:
  baseUrl: http://localhost:<port>
demo:
  method: backend
  wipesAppData: false
  seed: capture/seed.js
  env: { DATABASE_URL: postgres://localhost/<app>_capture } # a separate database
  services:
    - command: pnpm # or the server command itself (node server.js): a package manager may install before it runs
      args: [dev]
      cwd: apps/<app>
      ready: { url: http://localhost:<port>/ }
      timeoutMs: 120000
devices:
  browser: { kind: browser, size: [1280, 800] }
themes: [light, dark]
screens:
  - { name: home, open: /, waitMs: 1500, devices: [browser] } # without devices, a screen runs on every device
journeys:
  - name: tour
    steps:
      - open: /
      - wait: 1500
      - tap: { text: Add task }
      - type: { into: { label: Title }, text: Buy milk }
      - press: enter
      - waitFor: { text: Buy milk }
      - wait: 1000 # leave the result on screen
    outputs:
      - { profile: web-clip, device: browser, theme: light }
```

`demo.method: backend` needs at least one service. `wipesAppData` is `false` because each job uses a temporary browser profile.

## capture.yaml to start from: extension

```yaml
version: 1
app: <name>
driver: playwright
output: out/capture # outside the built extension folder; the default dist/<app> can fall inside it
playwright:
  extension: dist # the built folder, from the project root
  routes:
    https://www.example.com/feed/: capture/feed.html # a made-up page the content scripts run on
demo:
  method: storage
  wipesAppData: false
  seed: capture/seed.js
devices:
  browser: { kind: browser, size: [1280, 800] }
themes: [light]
screens:
  - name: popup
    open: "https://www.example.com/feed/"
    steps:
      - popup: popup.html
  - { name: options, open: options.html, waitMs: 1000 }
  - { name: on-page, open: "https://www.example.com/feed/", waitMs: 1000 }
```

Use `open: popup.html` or `options.html` for extension pages. A page on the web goes in `routes` and is opened by its full URL.

## Read the extension first

- Screens come from `manifest.json` (`options_ui`, `action.default_popup`, `side_panel`). Do not assume `popup.html` exists.
- **Show the page the extension works on.** Extension pages alone do not say what it is for. For a content script, add a screen of the routed page with the extension's button or mark on it, before anything is opened, and start each journey there. A dialog that covers the page does not replace that screen.
- Show a toolbar popup or side panel over the page it acts on, not alone: `open` the routed page, then the step `popup: popup.html`, or `popup: { page: sidepanel.html, dock: side }`. Later steps find targets in both. The popup takes its own size; give `size: [w, h]` if it comes out wrong. It has no toolbar and `window.close()` does nothing.
- A route must match the manifest's `content_scripts.matches`, or nothing is injected.
- A fixture must have the elements the content script looks for. Find its selectors in the source (`querySelector`) and copy their shape, not the site's look.
- Find the real storage keys by searching for `chrome.storage` before writing the seed. The keys below are examples.

## Seed script

The seed is evaluated in the page before every screen and journey. Its last expression is awaited if it is a promise. There is no top-level `await`, so chain promises:

```js
// Extension origin, so chrome.storage works.
chrome.storage.local
  .clear()
  .then(() => chrome.storage.local.set({ onboarded: true, notes: [{ title: "Groceries", body: "Milk, eggs" }] }));
```

For a web app on `baseUrl /`, the seed clears the app's data through a reset endpoint and then signs in (below).

## Lessons from real runs

- **Data carries over between jobs.** With a real backend, a journey changes what the next screenshot shows. Reset the data in the seed before every job.
- **Sign-in rate limits.** Sign up once in a long-running seed service. Serve the session cookie from a small localhost endpoint. The seed fetches it with `credentials: "include"`, because cookies are shared across localhost ports. The endpoint must send `Access-Control-Allow-Origin` set to the app's origin (not `*`) and `Access-Control-Allow-Credentials: true`.
- **A separate database.** Set `demo.env` to a capture-only database. The reset script refuses any database name that does not mark it as the capture one.
- **Extensions and network.** Page requests to other non-local hosts are blocked. Service worker requests are not, so point any provider or API address the extension uses at localhost in the seed.
- **Content scripts need a change to react.** A content script that uses MutationObserver does nothing on a static fixture. Add the content after load, with a `setTimeout` that inserts a `<template>`.
- **Fixtures are made up.** A fixture page copies no third-party branding, logo or text.
- **Judging pictures.** A picture is the viewport, so a scrolling page is cut at the bottom; that is expected. When two screens are the same picture, remove one or give it another state; use `sameAs` only when both really must be kept.
- **Look at every result.** A passing run does not prove the pictures or videos are right. Open every picture and pull frames from every video, as in step 9 of the skill.

## Targets and steps

- `id` is the `data-testid`, `text` is the visible whole text, and `label` matches only `aria-label` or `<label>`: a button's visible words are `text`.
- A placeholder alone is not a target. The field needs a label.
- `type` takes `into` and `text`. `press` takes a key name. `waitFor` takes a target.
- The steps are open, tap, type, press, scroll, wait, waitFor. There is no `do` step.

## Failures

- `playwright.extension: no manifest.json`: the extension is not built. Build it, then run again.
- A target not found: a missing label, or a `waitFor` before the page is ready. Fix the target in the app or add the missing wait. Never remove the step.
