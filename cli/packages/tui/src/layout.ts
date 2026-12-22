// Width rules for the UI, pure so tests can use them. Below 110 columns the details go under the list (stacked) so the list
// keeps the whole width and its state badges are never cut; from 110 up they sit beside it, with both widths capped so a
// wide terminal does not push the details box to the far edge.

export const STACK_BELOW = 110;
export const STACKED_DETAILS_LINES = 10;
export const STACKED_PREVIEW_LINES = 16;

export const layoutFor = (cols = 100) => {
  const stacked = cols < STACK_BELOW;
  const listWidth = stacked ? cols : cols >= 130 ? 66 : 62;
  return {
    cols,
    stacked,
    listWidth,
    detailsWidth: stacked ? cols : Math.min(cols - listWidth, 60),
  };
};

// Token counts for the header: 3100 -> "~3.1k", 840 -> "~840", unknown -> "-".
export const compactTokens = (count: number | null | undefined) =>
  count === null || count === undefined
    ? "-"
    : count < 1000
      ? `~${count}`
      : `~${(count / 1000).toFixed(1).replace(/\.0$/, "")}k`;

// Cuts `text` to `width` characters with … in the middle, keeping both ends (paths, long names).
export const middle = (text: unknown, width: number) => {
  const chars = [...String(text)];
  if (chars.length <= width) {
    return chars.join("");
  }
  if (width <= 1) {
    return "…".slice(0, Math.max(width, 0));
  }
  const keep = width - 1;
  const head = Math.ceil(keep / 2);
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - (keep - head)).join("")}`;
};

// Cuts to `width` with … at the end (messages).
export const end = (text: unknown, width: number) => {
  const chars = [...String(text)];
  return chars.length <= width
    ? chars.join("")
    : `${chars.slice(0, Math.max(width - 1, 0)).join("")}…`;
};

export const pad = (
  text: string,
  width: number,
  align: "left" | "right" = "left"
) => {
  const gap = Math.max(width - [...text].length, 0);
  return align === "right" ? " ".repeat(gap) + text : text + " ".repeat(gap);
};

// Screen rows a line takes when it wraps at words, as Ink does (a word longer than the width is broken).
export const wrappedRows = (line: string, width: number) => {
  let rows = 1;
  let used = 0;
  for (const word of line.split(" ")) {
    const size = [...word].length;
    if (used > 0 && used + 1 + size > width) {
      rows += 1;
      used = 0;
    }
    used += (used > 0 ? 1 : 0) + size;
    while (used > width) {
      rows += 1;
      used -= width;
    }
  }
  return rows;
};

// A preview that needs more than `max` rows keeps its first lines and its last two (the question and the keys).
export const clipLines = (lines: string[], max: number, width: number) => {
  const rowsOf = (some: string[]) =>
    some.reduce((sum, line) => sum + wrappedRows(line, width), 0);
  if (rowsOf(lines) <= max) {
    return lines;
  }
  const tail = lines.slice(-2);
  const head = lines.slice(0, -2);
  const room = Math.max(max - rowsOf(tail) - 1, 1);
  while (head.length > 1 && rowsOf(head) > room) {
    head.pop();
  }
  return [
    ...head,
    `… ${lines.length - head.length - tail.length} more lines`,
    ...tail,
  ];
};

// Details that need more than `max` rows stop there: the line that does not fit ends in … (`e` opens the whole file).
export const clipDetails = (
  lines: string[],
  max: number,
  width: number,
  wraps: (line: string) => boolean
) => {
  const out: string[] = [];
  let left = max;
  for (const line of lines) {
    if (left <= 0) {
      break;
    }
    let text = line;
    if (wraps(line)) {
      while (wrappedRows(text, width) > left) {
        const cut = text.lastIndexOf(" ", text.length - 3);
        // No space left to cut at: cut by length.
        text =
          cut > width
            ? `${text.slice(0, cut)} …`
            : `${[...text].slice(0, width * left - 2).join("")} …`;
        if (cut <= width) {
          break;
        }
      }
    }
    out.push(text);
    left -= wraps(line) ? wrappedRows(text, width) : 1;
  }
  return out;
};
