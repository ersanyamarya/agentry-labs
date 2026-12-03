// Sharing Claude user items with OpenCode (docs/opencode-support.md). One hook per screen: the OpenCode column (a checkbox
// per row), the O key, and the preview dialog it opens. Nothing shows unless OpenCode's folder exists. Sharing applies to
// all projects, and the preview says so; `agentry fix --undo` reverts. Skills are native to OpenCode: no column there.

import { messages } from "@agentry/core/messages";
import { toast } from "sonner";
import { useAppData } from "../lib/app-data.js";
import {
  type OpenCodeKind,
  type OpenCodeShare,
  opencodeOf,
  opencodeShareOf,
} from "../lib/opencode.js";
import { client } from "../lib/orpc.js";
import type { Column } from "./list-screen.js";
import { usePreviewFlow } from "./preview-flow.js";

const m = messages();
const OC = m.opencode;
const OCU = OC.ui;
const t = m.web.opencode;

// The key, named as in useShortcuts (an arrow under a capital key reads to the linter as a component).
export const OPENCODE_KEY = "O";

export const useOpenCode = () => {
  const { data, dir } = useAppData();
  const state = opencodeOf(data);
  const flow = usePreviewFlow();

  // The item's own checkbox: share when it is not shared, unshare when it is; a row that cannot be shared says why.
  const share = (cell?: OpenCodeShare) => {
    if (!state) {
      return;
    }
    if (!(cell?.kind && cell.name)) {
      toast.message(cell?.why ?? OCU.cannot);
      return;
    }
    const { kind, name } = cell;
    const action = cell.shared ? "unshare" : "share";
    const input = { dir, action, kind, name } as const;
    flow.start({
      title: OC.preview[action](OC.kinds[kind], name),
      preview: () => client.opencode.previewOpenCode(input),
      apply: () => client.opencode.applyOpenCode(input),
    });
  };

  // The column for a screen's rows: `forRow` says what each row can do. Empty while OpenCode is not shown.
  const column = <T,>(
    forRow: (row: T) => OpenCodeShare | undefined
  ): Column<T>[] =>
    state
      ? [
          {
            header: OCU.column,
            className: "w-32",
            cell: (row) => {
              const cell = forRow(row);
              const ok = Boolean(cell?.kind && cell.name);
              const label = ok
                ? cell?.shared
                  ? OC.states.shared
                  : OC.states.notShared
                : OCU.cell[cell?.state ?? "none"];
              return (
                <span
                  className="flex items-center gap-2"
                  title={
                    ok
                      ? cell?.shared
                        ? t.sharedTip
                        : t.shareTip
                      : (cell?.why ?? OCU.cannot)
                  }
                >
                  <input
                    aria-label={
                      ok && cell?.kind && cell.name
                        ? t.checkboxAria(
                            OC.kinds[cell.kind],
                            cell.name,
                            cell.shared
                          )
                        : (cell?.why ?? OCU.cannot)
                    }
                    checked={Boolean(cell?.shared)}
                    className="accent-primary size-4"
                    disabled={!ok}
                    onChange={() => share(cell)}
                    onClick={(event) => event.stopPropagation()}
                    type="checkbox"
                  />
                  <span className="text-muted-text text-xs">{label}</span>
                </span>
              );
            },
          },
        ]
      : [];

  return {
    column,
    dialog: flow.dialog,
    // The key hint line of a screen, with the OpenCode key added while OpenCode is shown.
    hint: (base: string) => (state ? `${base} · ${t.hint}` : base),
    // O on the selected row, in the shape useListState's `keys` take.
    keys: <T,>(
      forRow: (row: T) => OpenCodeShare | undefined
    ): Record<string, (row: T | undefined) => void> =>
      state
        ? {
            [OPENCODE_KEY]: (row) => {
              if (row !== undefined) {
                share(forRow(row));
              }
            },
          }
        : {},
    share,
    // The cell of one Claude item: its name among the user items, or why this row cannot be shared.
    shareOf: (kind: OpenCodeKind, name?: string, fallback?: string) =>
      opencodeShareOf(state, kind, name, fallback),
    state,
  };
};
