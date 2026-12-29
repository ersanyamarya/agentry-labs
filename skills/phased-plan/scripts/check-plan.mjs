#!/usr/bin/env node
// Checks a phased plan's mechanical rules: phase sections, Value/Done when lines, task table shape, checkboxes, models,
// and that rows marked "[batch X]" list their files after "Files:" and share none within a phase.
// Usage: node check-plan.mjs <plan.md> [--models "<small>,<mid>,<large>"] [--serial "<id>,..."] [--limit N]
// --models defaults to the portable tier labels SMALL,MID,LARGE; pass model IDs when the plan names them.
// --serial names models that run one row at a time, so a batch may hold only one of their rows.
import fs from 'node:fs';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: {
		limit: { type: 'string', default: '15' },
		models: { type: 'string', default: 'SMALL,MID,LARGE' },
		serial: { type: 'string', default: '' },
	},
});

if (positionals.length !== 1) {
	console.error('Usage: node check-plan.mjs <plan.md> [--models "<small>,<mid>,<large>"] [--serial "<id>,..."] [--limit N]');
	process.exit(1);
}

const lines = fs.readFileSync(positionals[0], 'utf8').split('\n');
const limit = Number(values.limit);
const allowed = values.models.split(',').map((m) => m.trim());
const priciest = allowed[allowed.length - 1];
const serial = values.serial.split(',').map((m) => m.trim()).filter(Boolean);
// Bare gemini-* IDs are the agy CLI's; a harness's own models carry a provider prefix.
const overEffort = /^gemini-.*-(high|xhigh)$/;

const errors = [];
const phases = [];
const priciestRows = [];
const modelCounts = Object.fromEntries(allowed.map((m) => [m, 0]));
let current;

for (const m of serial) if (!allowed.includes(m)) errors.push(`--serial model "${m}" is not in --models`);

const filesOf = (task) => {
	const list = task.match(/\bFiles:(.*)$/)?.[1] ?? '';
	return [...list.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim().replace(/^\.\//, '').replace(/\/+$/, ''));
};
const overlaps = (a, b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

function checkBatch(n, task, model) {
	const id = task.match(/^\[batch ([^\]]+)\]/i)?.[1].trim().toUpperCase();
	if (!id) return;
	const files = filesOf(task);
	if (files.length === 0) errors.push(`L${n}: batch ${id} row has no "Files:" list of backticked paths`);
	const rows = current.batches.get(id) ?? [];
	for (const row of rows) {
		const shared = files.find((f) => row.files.some((g) => overlaps(f, g)));
		if (shared) errors.push(`L${n}: batch ${id} shares "${shared}" with L${row.n}`);
		if (model === row.model && serial.includes(model)) {
			errors.push(`L${n}: batch ${id} has a second "${model}" row (L${row.n}); it runs one at a time`);
		}
	}
	current.batches.set(id, [...rows, { files, model, n }]);
}

// Unescaped pipes split table cells, even inside backticks.
const cellsOf = (line) => line.replace(/\\\|/g, '\u0000').split('|').slice(1, -1).map((c) => c.trim());

for (const [index, line] of lines.entries()) {
	const n = index + 1;
	const phase = line.match(/^##\s+Phase\s+(\S+?):?\s+(.*)$/);
	if (phase) {
		current = { batches: new Map(), done: 0, doneWhen: false, line: n, name: `Phase ${phase[1]}: ${phase[2]}`, tasks: 0, value: false };
		phases.push(current);
		continue;
	}
	if (/^##\s/.test(line)) {
		current = undefined;
		continue;
	}
	if (!current) continue;
	if (line.startsWith('**Value:**')) current.value = true;
	if (line.startsWith('**Done when:**')) current.doneWhen = true;
	if (!/^\|\s*\[/.test(line)) continue;

	const cells = cellsOf(line);
	current.tasks += 1;
	if (cells.length !== 3) {
		errors.push(`L${n}: task row has ${cells.length} cells, expected 3 (escape "|" inside a cell as "\\|")`);
		continue;
	}
	const [box, task, model] = cells;
	if (box === '[x]') current.done += 1;
	else if (box !== '[ ]') errors.push(`L${n}: checkbox is "${box}", expected "[ ]" or "[x]"`);
	if (!task) errors.push(`L${n}: empty task description`);
	if (!allowed.includes(model)) errors.push(`L${n}: model "${model}" is not one of ${allowed.join(', ')}`);
	else modelCounts[model] += 1;
	if (overEffort.test(model)) errors.push(`L${n}: model "${model}" is above medium effort; agy rows use low or medium`);
	checkBatch(n, task, model);
	if (model === priciest) priciestRows.push(`L${n} ${current.name.split(':')[0]}: ${task.slice(0, 90)}`);
}

for (const p of phases) {
	if (!p.value) errors.push(`L${p.line}: ${p.name} has no "**Value:**" line`);
	if (!p.doneWhen) errors.push(`L${p.line}: ${p.name} has no "**Done when:**" line`);
	if (p.tasks === 0) errors.push(`L${p.line}: ${p.name} has no task rows`);
}
if (phases.length === 0) errors.push('no "## Phase <n>: <title>" headings found');
for (const heading of ['How to use this plan', 'Decisions log']) {
	if (!lines.some((l) => new RegExp(`^##\\s+${heading}`, 'i').test(l))) errors.push(`missing "## ${heading}" section`);
}

console.log(
	JSON.stringify(
		{
			errors: errors.slice(0, limit),
			errorCount: errors.length,
			models: modelCounts,
			phases: phases.map((p) => `${p.name.slice(0, 60)}: ${p.done}/${p.tasks} done`),
			priciestModelRows: priciestRows.slice(0, limit),
		},
		null,
		2,
	),
);
process.exit(errors.length > 0 ? 1 : 0);
