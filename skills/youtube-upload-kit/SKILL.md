---
name: youtube-upload-kit
author: Sanyam Arya
description: Turn a finished OpenFilm film into a YouTube upload kit - the rendered MP4 with no captions burned in, a separate SRT caption file timed to the voice-over, a 1280x720 thumbnail in the film's own style, and every upload form field (title, description with chapters, tags, audience, altered content, captions, category) checked against YouTube's limits. Use when the user says the video is final and asks to "prepare it for YouTube", "make the YouTube upload", "generate the thumbnail and captions", "give me the YouTube form fields", or "publish this film on YouTube".
argument-hint: "[openfilm-project-folder] [--lang en]"
---

# YouTube upload kit

Produce everything a YouTube upload needs from a finished OpenFilm project. Scripts render the thumbnail, build the captions and check the hard limits; the model writes the metadata and designs the thumbnail.

All output goes to `<project>/youtube/`: `<name>.mp4`, `<name>.<lang>.srt`, `thumbnail.png`, `fields.json`.

1. **Resolve the film and the tools**
   - Use the folder given as the argument. Otherwise use the current folder if it holds `film.html`; otherwise ask which project under the OpenFilm projects library. Name it `<name>` after the folder.
   - Caption language defaults to `en`; use `--lang` or the film's spoken language when it is plainly something else.
   - Check `node`, `ffmpeg`, `ffprobe` and a Chromium-based browser are available. Stop and say which one is missing, and ask before installing anything.
   - Read `film.html`. Only unmuted, visible tracks count. If the user is still editing, stop: this skill runs on a final film.

2. **Render the video without captions**
   - Execute `npx -y openfilm@latest render --out youtube/<name>.mp4` from the project folder, in the background when the tool allows it. OpenFilm pages never draw subtitles, and render adds no subtitle stream, so nothing is burned in.
   - Meanwhile, execute `node ${CLAUDE_SKILL_DIR}/scripts/film-shots.mjs <project>` for the shot list: each shot's start, end and on-screen text. A shot with empty text builds its content in script: execute `npx -y openfilm@latest look <seconds>` for its middle and read the frame. If a shot's text looks like captions of the voice-over drawn on screen, tell the user those are part of the picture.

3. **Build the caption file**
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/film-captions.mjs <project> --out <project>/youtube/<name>.<lang>.srt`. It maps each voice clip's word-timed `.vtt` to film time (trims and speed included) and wraps long captions to two lines.
   - `audioWithoutTranscript` lists every audible sound file with no `.vtt`. Decide from its name, its place in `film.html` and, if unsure, a listen-free check of its length (music beds run long, voice lines run a few seconds) which are speech. Never transcribe music or sound effects. For each speech file, get a word-timed transcript, local first:
     1. Execute `node ${CLAUDE_SKILL_DIR}/scripts/local-asr.mjs <file> --language <lang>`. It asks a local OpenAI-compatible transcription server (VoiceStudio at `http://127.0.0.1:3900` by default; `--url` or `LOCAL_ASR_URL` for another) for word timestamps and writes the `.vtt` beside the file. Free, offline, no quota.
     2. If it exits 2 (no local server), execute `npx -y openfilm@latest get asr --src <file>`. That is not local: it sends the audio to the transcript service connected in Studio. On a 503, wait a minute and retry a few times. On a 429 (quota) or no service connected, stop retrying and tell the user to choose another transcript service in Studio (Settings → Services) or to start VoiceStudio.
   - Re-run the caption script. It splits long cues at word times so every caption fits two lines.
   - Read the `.vtt` files and fix words the transcriber misheard: product names, people's names and terms that appear in the film's pages or the user's script. Edit only the word, never the timestamps, then re-run the caption script.
   - With no speech at all, the script writes no file (`out` is null): skip captions and say so.

4. **Write the form fields**
   - Read `references/youtube-fields.md`.
   - Build chapters from the shot list, merging shots into 3 to 6 story beats of at least 10 seconds each.
   - Take facts only from the film's pages, the project files and the user's messages: URLs, install commands, platforms, prices, features. Look up a package or URL before listing it when a command-line check exists (`npm view`, a HEAD request). Leave out what cannot be confirmed.
   - Write `<project>/youtube/fields.json`.

5. **Design the thumbnail**
   - Read `references/thumbnail-guide.md`.
   - Copy `assets/thumbnail-starter.html` to `<project>/thumbnail.html` (beside the pages, so their relative paths work) unless one exists, then rebuild it with the film's stylesheet, logo and strongest frame.
   - Execute `node ${CLAUDE_SKILL_DIR}/scripts/render-thumbnail.mjs <project>/thumbnail.html --out <project>/youtube/thumbnail.png`.
   - Read the PNG. Fix overlaps, cut-off text, leaking styles and anything unreadable at small size, then render again.

6. **Check everything**
   - When the render has finished, execute `node ${CLAUDE_SKILL_DIR}/scripts/check-upload.mjs --video <project>/youtube/<name>.mp4 --thumb <thumbnail> --srt <srt> --fields <project>/youtube/fields.json`.
   - Fix every FAIL in the file it names and re-run until none remain. A true peak above -1 dBFS means lowering volumes in `film.html` and rendering again: ask first, because that changes the film.
   - Look at one rendered frame during speech (`ffmpeg -ss <t> -i <mp4> -frames:v 1 <png>`, then read it) to confirm no caption text is in the picture.

7. **Report**
   - Send the MP4, SRT and thumbnail to the user if the harness can send files.
   - Give the form as a table, with title, description and tags in copyable blocks.
   - Give the caption upload path: Subtitles, Add language, Upload file, With timing.
   - Name the choices that are the user's: audience (made for kids), altered or synthetic content, and anything left out because it could not be confirmed.
   - State the check results and the loudness. YouTube normalises to about -14 LUFS.

`scripts/film-parse.mjs` is the shared `film.html` parser that `film-shots.mjs` and `film-captions.mjs` import.
