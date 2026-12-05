# Thumbnail design

The thumbnail is a web page rendered to a 1280×720 image. It reuses the film's own look so it reads as the same brand.

## Reuse the film

1. Link the film's shared stylesheet and fonts (look for a CSS file the pages share, `@font-face` rules, colour tokens on `:root`).
2. Reuse its logo, product screenshots or mocked UI pieces from `assets/` or its shared scripts. A recognisable product element beats a generic icon.
3. Pick the film's strongest frame as the visual anchor: the payoff moment, usually the shot after the problem is solved. `npx -y openfilm@latest look <seconds>` shows a frame at full size.

## Composition

1. Lay the page out at 1920×1080; the renderer scales it to 1280×720.
2. Headline: 2 to 4 words, at least 130 px tall at 1920 wide, on one side. It must still read at 168×94, the size YouTube shows in search.
3. One badge or pill for the hook word (for example "AI", "MCP", "Free", "in 60 s"). Two at most.
4. The visual anchor on the other side, large. One idea, not a collage.
5. The product logo and name, big enough to read at small size (logo at least 100 px tall at 1920 wide).
6. Keep the bottom-right 220×90 px (at 1920 wide) free of text: YouTube puts the duration there.
7. High contrast: light text on the film's dark background, or the reverse. No thin fonts, no text smaller than 40 px at 1920 wide.
8. The page is static: no animation, no `window.film`. A module script may build parts of the layout from the film's shared code.

## Check

Render it, then read the PNG. Look for overlapping elements, text cut off at the edges, styles leaking in from the shared CSS (a class name that already means something there), and anything unreadable at small size.
