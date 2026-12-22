// Colour choices for the UI, as plain Ink Text props ({ color, dimColor, bold }), so they are pure and testable.
// Rows carry segments [{ text, style? }]; components turn them into <Text {...style}>. NO_COLOR (set and non-empty,
// https://no-color.org) drops the colour props but keeps bold, dim and inverse, and every badge is also a word
// (on, off, partial, error...), so nothing depends on colour alone.

import { messages, withProject } from "@agentry/core/messages";
import type { Severity } from "@agentry/core/types";
import React from "react";
import { type Icons, iconsFor } from "./icons.js";
import type { Seg, Style } from "./types.js";

const {
  core: { scopeNames },
  doctor: { headings },
  terms,
} = messages();
// The first word of a skill state: "loaded", and "not" for "not loaded".
const LOADED = terms.loaded;
const [NOT_LOADED = ""] = terms.notLoaded.split(" ");

export const seg = (text: string, style?: Style): Seg => ({
  text,
  ...(style && { style }),
});
export const plain = (segments: Seg[]) =>
  segments.map(({ text }) => text).join("");

export const colorEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  !env.NO_COLOR;

export const ThemeContext = React.createContext<{
  ascii: boolean;
  color: boolean;
  icons: Icons;
}>({
  ascii: false,
  color: true,
  icons: iconsFor({}),
});

// The name of the project the UI shows, for texts that say "this project". Cut in the middle: it sits in fixed columns.
export const ProjectContext = React.createContext<string | undefined>(
  undefined
);
export const useNamed = () => {
  const name = React.useContext(ProjectContext);
  return (text: string) => (name ? withProject(text, name) : text);
};

export const useIcons = () => React.useContext(ThemeContext).icons;

// Returns a function that strips colour props when colour is off.
export const useStyle = () => {
  const { color } = React.useContext(ThemeContext);
  return (style: Style = {}): Style => {
    if (color) {
      return style;
    }
    const { color: _color, backgroundColor: _background, ...rest } = style;
    return rest;
  };
};

// Semantic colours: components ask for a role, not a colour name.
export const ROLE = {
  success: { color: "green" },
  muted: { color: "gray" },
  warn: { color: "yellow" },
  danger: { color: "red" },
  info: { color: "blue" },
  accent: { color: "cyan" },
  // Names from docs/web-ui-design.md "Tokens". Colour off drops the colour but keeps bold, dim and inverse.
  cursor: { color: "cyan", bold: true },
  selected: { color: "cyan", bold: true },
  dim: { dimColor: true },
  sidebar: { dimColor: true },
} satisfies Record<string, Style>;
const GREEN: Style = ROLE.success;
const GRAY: Style = ROLE.muted;
const YELLOW: Style = ROLE.warn;
const RED: Style = ROLE.danger;

// State words from the shelf, plugins, skills, MCP servers and hooks.
const STATES: Record<string, Style> = {
  on: GREEN,
  active: GREEN,
  off: GRAY,
  disabled: GRAY,
  parked: GRAY,
  [LOADED]: GREEN,
  [NOT_LOADED]: GRAY,
  partial: YELLOW,
  shadowed: YELLOW,
  "pending-approval": YELLOW,
  "not-here": YELLOW,
  broken: RED,
  rejected: RED,
  "not-installed": RED,
};
// Badges carry a symbol too, so the state reads without colour: ● on / active, ○ off / disabled, ◐ partial.
const SYMBOLS: Record<string, string> = {
  on: "●",
  active: "●",
  off: "○",
  disabled: "○",
  parked: "○",
  [LOADED]: "●",
  [NOT_LOADED]: "○",
  partial: "◐",
};
const word = (state: unknown) => String(state).replace(/^[●○◐]\s*/, "");
export const badgeText = (state: unknown) =>
  SYMBOLS[word(state).split(" ")[0]]
    ? `${SYMBOLS[word(state).split(" ")[0]]} ${word(state)}`
    : String(state);
// A skill is loaded or not loaded (MCP servers, hooks and plugins keep on / off): the badge for an on / off state.
export const skillBadgeText = (state: unknown) => {
  const key = word(state);
  return badgeText(
    key === "on" || key === "active"
      ? terms.loaded
      : key === "off" || key === "disabled"
        ? terms.notLoaded
        : state
  );
};
export const stateStyle = (state = ""): Style =>
  STATES[word(state).split(" ")[0]] ?? {};

// Off, disabled and parked rows are dimmed whole in the list.
const DIM_STATES = new Set(["off", "disabled", "parked", NOT_LOADED]);
// The one-column mark a list row shows for its state, with the mark's style and whether the whole row is dim. A word
// with no symbol gets a blank of the same width, so names stay aligned.
export const stateMark = (
  state = ""
): { dim: boolean; mark: string; style: Style } => {
  const [key = ""] = word(state).split(" ");
  return {
    mark: SYMBOLS[key] ?? " ",
    style: SYMBOLS[key] ? (STATES[key] ?? {}) : {},
    dim: DIM_STATES.has(key),
  };
};

export const SCOPE_STYLES: Record<string, Style> = {
  user: { color: "cyan" },
  global: { color: "cyan" },
  project: { color: "magenta" },
  local: { color: "magenta" },
  plugin: { color: "blue" },
  shelf: { color: "yellow" },
};
export const SCOPE_NAMES: Record<string, string> = {
  user: scopeNames.user,
  shelf: terms.library,
  "desktop-config": scopeNames.desktop,
  "desktop-extension": scopeNames.desktop,
};
export const scopeStyle = (scope: string): Style =>
  SCOPE_STYLES[scope] ??
  SCOPE_STYLES[
    Object.keys(SCOPE_NAMES).find((key) => SCOPE_NAMES[key] === scope) ?? ""
  ] ??
  {};

// Description cost: dim when small, yellow in the middle, red when large.
export const costStyle = (count: number | null | undefined): Style =>
  count === null || count === undefined || count < 100
    ? { dimColor: true }
    : count < 500
      ? YELLOW
      : RED;

export const SEVERITY: Record<
  Severity,
  { icon: string; style: Style; heading: string }
> = {
  error: { icon: "✖", style: RED, heading: headings.error },
  warning: { icon: "▲", style: YELLOW, heading: headings.warning },
  info: { icon: "ℹ", style: ROLE.info, heading: headings.info },
};
