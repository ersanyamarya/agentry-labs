// agentry-adhd: an OpenCode (V2) plugin that makes the i-have-adhd always-on flag work. The upstream plugin pushes its
// ruleset as a system block, which never reaches the model, so this sends the same ruleset once per session as a
// synthetic message (ctx.session.synthetic) after the first prompt, the way agentry-trail delivers its guidance.
// Active only while <opencode config>/.i-have-adhd-always exists; the ruleset is upstream's SKILL.md, read from
// OpenCode's package cache (newest copy) so it follows upstream updates.
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const flagPath = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "opencode", ".i-have-adhd-always");

// Newest cached upstream SKILL.md with its frontmatter stripped, or "".
function ruleset() {
	const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "opencode", "npm");
	const files = globSync("git-i-have-adhd-*/*/node_modules/i-have-adhd/skills/i-have-adhd/SKILL.md", { cwd: cache })
		.map((f) => join(cache, f))
		.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
	if (files.length === 0) return "";
	return readFileSync(files[0], "utf8").replace(/^---[^\S\r\n]*\r?\n[\s\S]*?\r?\n---[^\S\r\n]*(?:\r?\n|$)/, "").trim();
}

export default {
	id: "agentry-adhd",
	async setup(ctx) {
		const started = new Set(); // sessions that already got the ruleset
		try {
			await ctx.session.hook("prompt", async (event) => {
				if (typeof event?.prompt?.text !== "string" || event.prompt.text === "") return;
				const id = event.sessionID ?? "default";
				if (started.has(id) || !existsSync(flagPath())) return;
				started.add(id);
				let body = "";
				try {
					body = ruleset();
				} catch {
					// cache missing or unreadable: nothing to add
				}
				if (!body) return;
				const header = `ADHD MODE ACTIVE (always-on). The ruleset below applies to every response. "stop adhd mode" or "normal mode" turns it off for this session; delete ${flagPath()} to turn always-on off for good.`;
				try {
					await ctx.session.synthetic({ sessionID: event.sessionID, text: `${header}\n\n${body}`, description: "i-have-adhd always-on", resume: false });
				} catch {
					// a nudge that cannot be delivered is dropped, never an error in the user's turn
				}
			});
		} catch {
			// hook or synthetic API missing in this OpenCode: nothing to add
		}
	},
};
