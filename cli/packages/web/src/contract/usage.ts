// `refreshUsage`: reads what is new in the session logs on the server, so that the next `load` shows it. Nothing from the
// logs is in the answer.

import { z } from "zod";
import { base, dirInput } from "./shared.js";

export const refreshUsage = base
  .input(dirInput)
  .output(z.object({ ok: z.boolean() }));
