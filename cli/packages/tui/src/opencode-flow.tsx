// Share a Claude user item with OpenCode (docs/opencode-support.md). Same shape as copilot-flow.tsx: the data facade's
// previewOpenCode, a confirm step, then applyOpenCode on y. Sharing applies to all projects, and the preview says so.
// `agentry fix --undo` restores what changed. There is no trust switch.

import { messages } from "@agentry/core/messages";
import { opencodeOf } from "./rows.js";
import type { Api, Data, Row } from "./types.js";
import type { useFlow } from "./use-flow.js";

const { opencode: OC, flows } = messages();

type Flow = ReturnType<typeof useFlow>;
interface Ctx {
  api: Api;
  dir: string;
  flow: Flow;
}

// O on a row agentry can share or unshare.
export const startOpenCodeShare = async ({
  api,
  dir,
  flow,
  row,
}: Ctx & { row: Row }) => {
  const { opencodeKind: kind, opencodeName: name } = row;
  if (!(kind && name)) {
    return;
  }
  const shared = Boolean(row.opencodeShared);
  const action = shared ? "unshare" : "share";
  const call = { dir, action, kind, name } as const;
  const preview = await api.previewOpenCode(call);
  flow.begin({
    kind: "confirm",
    title: flows.preview(OC.preview[action](OC.kinds[kind], name)),
    text: preview.text,
    appliable: preview.appliable,
    apply: () => api.applyOpenCode(call),
    done: shared
      ? OC.unsharedDone(OC.kinds[kind], name)
      : OC.sharedDone(OC.kinds[kind], name),
  });
};

// O on the Skills, MCP, Agents and Rules tabs. Returns true when the key was used; nothing happens (false) while
// OpenCode is not shown. A row that cannot be shared says why and writes nothing. Marked rows are ignored.
export const opencodeKey = (
  input: string,
  {
    api,
    data,
    dir,
    flow,
    notify,
    row,
  }: Ctx & { data: Data; notify: (message: string) => void; row?: Row }
): boolean => {
  if (input !== "O" || !opencodeOf(data)) {
    return false;
  }
  if (row?.opencodeKind) {
    startOpenCodeShare({ api, dir, flow, row });
  } else {
    notify(row?.opencodeWhy ?? OC.ui.cannot);
  }
  return true;
};
