// agentry-trail: an OpenCode (V2) plugin that gives OpenCode trail's hook guidance. trail wires hooks for Claude Code,
// Codex and Pi only; this runs trail's own Claude hook shim (<claude config>/helpers/trail-hooks.cjs) for OpenCode:
//   - session-start guidance ("use trail first"), added once per session;
//   - a starting-points hint for each user prompt.
// On the first prompt of a session it also runs the trail autobuild helper (<claude config>/helpers/trail-autobuild.sh),
// so a new repo gets .trail/cache before trail build (no legacy graft/ folder) and an existing index stays fresh.
// Both guidance pieces go in as one synthetic message right after the prompt (ctx.session.synthetic), not into the system
// prompt: a pushed system block never reached the model on the claude-agent provider, and a synthetic message stays in
// the transcript. Nudges only: it never blocks a tool and never reads or writes learnings (trail sees OpenCode as an
// unknown host). Silent no-op when trail's shim is missing, the folder has no .trail/cache, a hook times out or answers
// badly. Off: TRAIL_HOOKS=0. Keep the default export the only export: OpenCode V1 would call every export as a plugin.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const claudeConfig = () => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
const shim = () => join(claudeConfig(), "helpers", "trail-hooks.cjs");
const autobuild = () => join(claudeConfig(), "helpers", "trail-autobuild.sh");

// Start trail's background build (once per session, first prompt) so a new repo is indexed under .trail/ and never
// falls back to the old graft/ folder. The helper does the pre-create; failures are ignored.
function build(dir) {
	if (process.env.TRAIL_HOOKS === "0" || !dir || !existsSync(autobuild())) return;
	try {
		spawnSync("sh", [autobuild()], {
			input: JSON.stringify({ cwd: dir }),
			env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
			stdio: ["pipe", "ignore", "ignore"],
			timeout: 5000,
		});
	} catch {
		// a missing or slow helper never blocks the prompt
	}
}

// trail's additionalContext for one hook event, or "".
function ask(arg, payload, dir) {
	if (process.env.TRAIL_HOOKS === "0" || !dir || !existsSync(join(dir, ".trail", "cache")) || !existsSync(shim())) return "";
	try {
		const run = spawnSync("node", [shim(), arg], {
			input: JSON.stringify({ cwd: dir, ...payload }),
			// TRAIL_INVOKED_AS makes the shim say `trail`, not its old name `graft` (Claude gets it from settings.json env).
			env: { ...process.env, CLAUDE_PROJECT_DIR: dir, TRAIL_INVOKED_AS: "trail" },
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
		const started = new Set(); // sessions that already got the session-start guidance
		try {
			await ctx.session.hook("prompt", async (event) => {
				const text = event?.prompt?.text;
				if (typeof text !== "string" || text === "") return;
				const id = event.sessionID ?? "default";
				const parts = [];
				if (!started.has(id)) {
					started.add(id);
					build(dir());
					parts.push(ask("session-start", { hook_event_name: "SessionStart", session_id: id, source: "startup" }, dir()));
				}
				parts.push(ask("prompt", { hook_event_name: "UserPromptSubmit", session_id: id, prompt: text }, dir()));
				const note = parts.filter(Boolean).join("\n\n");
				if (!note) return;
				try {
					await ctx.session.synthetic({ sessionID: event.sessionID, text: note, description: "trail guidance", resume: false });
				} catch {
					// a nudge that cannot be delivered is dropped, never an error in the user's turn
				}
			});
		} catch {
			// hook or synthetic API missing in this OpenCode: nothing to add
		}
	},
};
