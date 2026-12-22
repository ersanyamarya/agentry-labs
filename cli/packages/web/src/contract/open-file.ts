// Opens a file in the user's editor, on the machine the server runs on. Core refuses a path that `load` does not list.

import { z } from "zod";
import { base, dirSchema, outcomeSchema } from "./shared.js";

export const openFile = base
  .input(z.object({ dir: dirSchema, file: z.string().min(1).max(4096) }))
  .output(outcomeSchema);
