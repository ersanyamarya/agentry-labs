// Types shared by the TUI modules: rows, theme styles, footer keys and the props every tab takes.

import type { CatalogInstall, CatalogKind } from "@agentry/core/catalog";
import type { createData } from "@agentry/core/data";
import type { HarnessItem } from "@agentry/core/harness-summary";
import type { Finding, Severity } from "@agentry/core/types";
import type { TextProps } from "ink";
import type { layoutFor } from "./layout.js";

// Plain Ink Text props (colour, dim, bold, inverse) so styles stay pure and testable.
export type Style = Pick<
  TextProps,
  "color" | "backgroundColor" | "dimColor" | "bold" | "inverse"
>;
export interface Seg {
  // What to draw instead of `text` when colour is off (a state mark carries its word then).
  plain?: string;
  style?: Style;
  text: string;
}
// One fixed-width column on the right of a row.
export interface Cell {
  align: "left" | "right";
  /** Left out when the names would get too little room (see list.tsx). */
  optional?: boolean;
  parts: Seg[];
  width: number;
}

// [key, text, short text]
export type KeyHint = [string, string, string?];

// One list row. Section headers and spacers set `header`; the other fields depend on the tab that builds the row.
export interface Row {
  // backups
  backup?: string;
  blank?: boolean;
  cells?: Cell[];
  details?: string[];
  enabled?: boolean;
  file?: string;
  finding?: Finding;
  frontmatter?: Record<string, string>;
  globalOn?: boolean;
  // skills
  group?: string;
  /** Doctor: a coding agent that enter turns on or off. */
  harness?: HarnessItem;
  header?: boolean;
  // hooks
  hook?: string;
  hookOff?: boolean;
  hookScope?: string;
  id: string;
  installed?: string | null;
  installs?: CatalogInstall[];
  // catalog
  item?: string;
  itemKind?: CatalogKind;
  kind?: string;
  label: string;
  // Styles for the first characters of the label, in order (a dim kind glyph, a coloured [id]); the rest is `labelStyle`.
  labelRuns?: { len: number; style?: Style }[];
  labelStyle?: Style;
  // mcp
  mcp?: string;
  mcpEnable?: boolean;
  mcpProject?: boolean;
  mcpUser?: boolean;
  note?: string;
  outdated?: boolean;
  plugin?: string;
  // plugins
  pluginScopes?: string[];
  projectOn?: boolean;
  projectOnly?: boolean;
  restorable?: boolean;
  // rules
  ruleFile?: string;
  ruleTitle?: string;
  // doctor
  severity?: Severity;
  shelvable?: boolean;
  shelved?: boolean;
  skill?: string;
  // The number the sort key orders by (tokens, or bytes in Backups); rows without one sort last, whatever the direction.
  sortCost?: number;
  /** How often the item was used, for the same key; rows without one sort last too. */
  sortUsed?: number;
  // The state word (active, on, off, disabled, parked, partial...). When set, ListPane draws its mark (stateMark in
  // theme.ts) between the cursor and the name, dims the whole row when it is off, disabled or parked, and under NO_COLOR
  // adds the word as a trailing STATE column. Rows without it draw as before. A column-header row above stated rows sets
  // `state: "STATE"`: an unknown word gets a blank mark (so its label lines up over the names) and, under NO_COLOR, a dim
  // `STATE` header cell.
  state?: string;
  target?: string;
  why?: string;
}

export type Api = ReturnType<typeof createData>;
export type Data = ReturnType<Api["load"]>;
export type Layout = ReturnType<typeof layoutFor>;

// false: unlocked, true: a modal step is open, "typing": text is being typed (q and tab keys must not act).
export type Lock = boolean | "typing";
export type SetLock = (value: Lock) => void;

// Props shared by every tab.
export interface TabProps {
  active: boolean;
  api: Api;
  copy: (text: string) => void;
  data: Data;
  dir: string;
  height: number;
  layout: Layout;
  lock: SetLock;
  notify: (message: string) => void;
  openFile: (file: string | undefined) => void;
  reload: () => Promise<void> | void;
  setKeys: (keys: KeyHint[]) => void;
}
