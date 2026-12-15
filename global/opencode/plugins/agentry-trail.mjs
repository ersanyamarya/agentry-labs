// agentry-trail: an OpenCode (V2) plugin that gives OpenCode trail's hook guidance. trail wires hooks for Claude Code,
// Codex and Pi only; this runs trail's own Claude hook shim (<claude config>/helpers/graft-hooks.cjs) for OpenCode:
//   - session-start guidance ("use trail first") in the system prompt of every call of a session;
//   - a starting-points hint for each user prompt, in the system prompt until the next prompt.
// Nudges only: it never blocks a tool and never reads or writes learnings (trail sees OpenCode as an unknown host).
// Silent no-op when trail's shim is missing, the folder has no .trail/cache, a hook times out or answers badly.
// Off: TRAIL_HOOKS=0. Keep the default export the only export: OpenCode V1 would call every export as a plugin.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const shim = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "helpers", "graft-hooks.cjs");

// trail's additionalContext for one hook event, or "".
function ask(arg, payload, dir) {
	if (process.env.TRAIL_HOOKS === "0" || !dir || !existsSync(join(dir, ".trail", "cache")) || !existsSync(shim())) return "";
	try {
		const run = spawnSync("node", [shim(), arg], {
			input: JSON.stringify({ cwd: dir, ...payload }),
			env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
			encoding: "utf8",
			timeout: 8000,
		});
		return JSON.parse(run.stdout).hookSpecificOutput?.additionalContext ?? "";
	} catch {
		return "";
	}
}

export default {
	id: "agentry-trail",
	async setup(ctx) {
		const dir = () => ctx?.location?.directory ?? process.cwd();
		const guidance = new Map(); // sessionID -> session-start text, asked once
		const hints = new Map(); // sessionID -> hint for the latest prompt
		try {
			await ctx.session.hook("prompt", (event) => {
				const text = event?.prompt?.text;
				if (typeof text !== "string" || text === "") return;
				hints.set(event.sessionID ?? "default", ask("prompt", { hook_event_name: "UserPromptSubmit", session_id: event.sessionID, prompt: text }, dir()));
			});
		} catch {
			// hook API missing in this OpenCode: nothing to add
		}
		try {
			await ctx.session.hook("context", (event) => {
				const id = event?.sessionID ?? "default";
				if (!guidance.has(id)) guidance.set(id, ask("session-start", { hook_event_name: "SessionStart", session_id: id, source: "startup" }, dir()));
				for (const text of [guidance.get(id), hints.get(id)]) if (text) event.system.push({ type: "text", text });
			});
		} catch {
			// hook API missing in this OpenCode: nothing to add
		}
	},
};
