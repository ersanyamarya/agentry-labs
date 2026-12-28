# Demo data

Every picture and video shows made-up data only. No real account, name, host, path or token.

## Choose the method

Pick from where the app gets what it shows. `detect-surfaces.mjs` reports dependency signs; confirm them in the code.

| The app shows | `demo.method` | What to build |
|---|---|---|
| Data it saves itself (database, key-value store, files) | `storage` | A seed that fills that storage before the first screen. |
| Data from a backend in the same project | `backend` | Start that backend locally under `demo.services`, on a throwaway database, and seed it through its own API. |
| Data from hardware, permissions, or a service the project does not own | `fakes` | A replacement in code for the source, behind the demo switch. Also right for an app with no outside data. |

With several sources, take the method of the main one and fake or seed the rest. Tell the user the method and the reason, and wait for a yes.

`demo.method` and `demo.wipesAppData` are both required, also when nothing is wiped (`false`; always `false` for a harness).

For `fakes` in an app that reads devices or the network: give the app a seam at each source (a service class passed in), pass a made-up one from the demo code or the harness, and stop anything the startup code starts by itself (discovery, polling, sync). Seed settings in memory so the real ones are never read.

## Agree the story first

Propose names, amounts and a timeline as a short list, then wait for a yes. A good story:

- uses names from more than one culture, `example.com` or `.test` addresses
- fills every list enough to look used, including the states worth showing (an error row, something in progress)
- has dates counted back from now, never fixed dates, so a picture next year still looks current
- matches across screens (the total on the home screen equals the rows on the list)

If the backend refuses old timestamps, create the records through the API and then move their dates back in the throwaway database.

## The demo switch

- `DEMO=true` is fixed when the app is compiled (a compile-time define, build setting or build type), or is the test build itself. It is never a user setting or a runtime toggle. The tool always adds it.
- A build without it behaves exactly as before and contains no reachable demo sign-in.
- Run the demo step first in the startup code, before anything reads saved data or opens a connection.
- Refuse to start, with a message that says what to fix, when:
  - the build is a release build (build tools can remember the last defines, so an archive made after a capture could ship the demo)
  - any backend or sign-in address is not `localhost`, `127.0.0.1`, `[::1]` or `10.0.2.2` (Android emulator only)
  - a required define is missing. Never fall back to the address in the app's normal config.
- Never put a secret in `capture.yaml`; the tool refuses names like `TOKEN` or `API_KEY`.

## What gets deleted

The tool never deletes an app's data. A demo build that clears its own saved data needs `demo.wipesAppData: true`, and:

- its **own app ID**, so it installs beside the real app. A Mac window shares the user's library, so the tool refuses an ID that already has data no capture created.
- a clear of every store the app has (preferences, database, secure storage), not only the one being seeded
- the user's explicit yes, after naming what is cleared

A desktop, terminal or offscreen harness keeps every file in the folder the tool gives it (`CAPTURE_STATE_DIR` or `stateDir`) and never reads or writes the user's settings, history, keychain or defaults. Such a device cannot set `wipesAppData: true`.

## Things that spoil a picture

- One-time cards, dialogs, update prompts and permission requests: mark them as already seen in the seed.
- Sign-out or "not set up" states: sign the demo user in and mark onboarding done.
- Sync that overwrites the seed with an account's data: stop it in demo mode.
- Streaks, counters and "today" panels that read zero: seed an entry for today.

## Check that no real data is used

Do all four before showing the pictures:

1. Search the seed and demo code for real hosts, emails and tokens.
2. Confirm every address in `demo.env`, `demo.defines` and `ready.url` is local.
3. Confirm the guard works: build with a non-local address and see it refuse.
4. Look at every picture and video for a real name, path, host or account.
