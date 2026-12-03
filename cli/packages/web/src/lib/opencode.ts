// What the screens know about sharing with OpenCode, from `load`. Pure, so it is tested without a server. Same rules as the
// terminal UI's rows.ts: OpenCode shows only when its folder exists, a Claude user item can be shared (or unshared) when
// core lists it as shared or notShared, and any other row (native, other, project) says why it cannot.

import { messages } from "@agentry/core/messages";
import type { LoadData } from "../contract/index.js";

const OCU = messages().opencode.ui;

export type OpenCodeLoad = NonNullable<LoadData["opencode"]>;
export type OpenCodeKind = OpenCodeLoad["items"][number]["kind"];

// What an OpenCode cell needs for one row. `kind` and `name` are set when the row can be shared or unshared; otherwise
// `why` says why not.
export interface OpenCodeShare {
  kind?: OpenCodeKind;
  name?: string;
  shared: boolean;
  // The row's other state (native, other) when core has one: the cell names it instead of a bare dash.
  state?: "native" | "other";
  why?: string;
}

// The OpenCode state to show, or undefined: nothing about OpenCode appears without its folder.
export const opencodeOf = (load?: LoadData): OpenCodeLoad | undefined =>
  load?.opencode?.present && Array.isArray(load.opencode.items)
    ? load.opencode
    : undefined;

// The OpenCode cell of one Claude item. `name` is the item's name among the user items, or undefined for a row that is
// not one (project, plugin, library only); `fallback` is then the reason.
export const opencodeShareOf = (
  state: OpenCodeLoad | undefined,
  kind: OpenCodeKind,
  name: string | undefined,
  fallback: string = OCU.cannot
): OpenCodeShare | undefined => {
  if (!state) {
    return;
  }
  const item =
    name === undefined
      ? undefined
      : state.items.find((one) => one.kind === kind && one.name === name);
  if (item && (item.state === "shared" || item.state === "notShared")) {
    return { kind, name: item.name, shared: item.state === "shared" };
  }
  return {
    shared: false,
    state:
      item?.state === "native" || item?.state === "other"
        ? item.state
        : undefined,
    why: item?.why ?? fallback,
  };
};
