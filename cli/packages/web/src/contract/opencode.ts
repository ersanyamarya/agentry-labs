// Sharing Claude user items with OpenCode: core's opencodeState and its previewOpenCode / applyOpenCode pair (the names
// match createData, as every section does). A pair shares one input schema; apply has no dryRun (core's apply always
// writes). Skills are native to OpenCode, so a skill share writes nothing and previews as not appliable.

import { z } from "zod";
import {
  base,
  dirInput,
  dirSchema,
  nameSchema,
  outcomeSchema,
  previewSchema,
} from "./shared.js";

export const opencodeKindSchema = z.enum(["skill", "agent", "rule", "mcp"]);

// What load carries (core's OpenCodeState, share part only): zod strips the rest, so OpenCode's MCP inventory (headers,
// env, URLs) never reaches the browser. The same shape comes back from opencodeState.
export const opencodeStateSchema = z.object({
  present: z.boolean(),
  home: z.string(),
  items: z.array(
    z.object({
      kind: opencodeKindSchema,
      name: z.string(),
      state: z.enum(["native", "shared", "notShared", "other"]),
      why: z.string().optional(),
    })
  ),
  // Set when reading the state failed; the rest is core's empty fallback.
  loadError: z.string().optional(),
});

// share and unshare both name an item (one path segment: a skill folder, an agent or rule file name, an MCP server).
const opencodeInput = z.object({
  dir: dirSchema,
  action: z.enum(["share", "unshare"]),
  kind: opencodeKindSchema,
  name: nameSchema,
});

export const opencodeContract = {
  opencodeState: base.input(dirInput).output(opencodeStateSchema.nullable()),
  previewOpenCode: base.input(opencodeInput).output(previewSchema),
  applyOpenCode: base.input(opencodeInput).output(outcomeSchema),
};
