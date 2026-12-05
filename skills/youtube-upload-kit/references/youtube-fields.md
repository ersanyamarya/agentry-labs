# YouTube upload form

Fill every field below. `check-upload.mjs` enforces the hard limits; the rest is judgment.

## fields.json

Write the answers to `<out-dir>/fields.json` in this shape, then present them to the user as a table plus copyable blocks for title, description and tags:

```json
{
  "title": "",
  "description": "",
  "tags": [],
  "category": "Science & Technology",
  "audience": "No, it's not made for kids",
  "alteredContent": "No",
  "language": "English",
  "captionLanguage": "English",
  "captionCertification": "This content has never aired on television in the U.S.",
  "license": "Standard YouTube License",
  "embedding": "On",
  "playlist": "",
  "thumbnail": "thumbnail.png",
  "captions": "<name>.en.srt"
}
```

## Field rules

1. **Title**: 100 characters at most, about 60 shown in search. Lead with the outcome or promise the film shows, then the product name. No `<` or `>`.
2. **Description**: 5000 bytes at most, no `<` or `>`. The first two lines show above "more": say the problem and the result in them. Then:
   - **Chapters**: one line per chapter, `0:00 Title`. The first must be `0:00`, at least three, each at least 10 seconds, all inside the video. Build them from `film-shots.mjs`, merging short shots into story beats.
   - **Links**: only URLs and commands that appear in the film, the project or the user's message. Never invent a URL, a price, a platform list or a feature.
   - **Disclaimers**: say so when the film shows fictional companies or people, or mocked-up screens.
   - **Hashtags**: 3 to 5 at the end. The first three show above the title. More than 15 and YouTube ignores all of them.
3. **Tags**: 500 characters in total. Mix the product name, the topic and the phrases people search for. A tag containing a space costs two extra characters.
4. **Category**: the closest match, usually Science & Technology, Education, or People & Blogs for a personal channel.
5. **Audience**: "No, it's not made for kids" unless the film is aimed at children. This is a legal declaration (COPPA), so ask when unsure.
6. **Altered or synthetic content**: "Yes" when realistic content makes a real person seem to say or do something they did not, alters footage of real events or places, or shows realistic scenes that never happened. A synthetic narrator voice over mock-ups or animation is usually "No". Say which way the film points and that the choice is the user's.
7. **Language**: the spoken language of the video and of the title and description.
8. **Captions**: upload the SRT under Subtitles → Add language → Upload file → With timing. Certification: "This content has never aired on television in the U.S." for web-only films.
9. **License**: Standard YouTube License unless the user says Creative Commons.
10. **Embedding**: On, so the film can go on the user's website.
11. **Playlist**: suggest one only if the user has named it.
