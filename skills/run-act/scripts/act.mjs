#!/usr/bin/env node
// Lists the GitHub Actions jobs of a repo with a verdict for each, and runs one of them in act with a short report.
// Usage: node act.mjs jobs [--dir <repo>]
//        node act.mjs run <workflow.yml> <job> [--dir <repo>] [--event push] [--matrix key:value] [--with pkg,pkg]
//                         [--reviewed] [--docker] [--secrets] [--lines 40]
// Exit: 0 passed, 1 the job failed, 2 refused or not set up.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const WORKFLOWS = '.github/workflows';
const EVENTS = ['push', 'pull_request', 'workflow_dispatch', 'schedule', 'release', 'merge_group'];

// Commands and actions that change something outside the container. A hit is refused, so a false hit is the cheap side.
// Flags may stand between a tool and its verb (pnpm -r publish, kubectl -n web apply), up to the end of the command.
const PUBLISHES = [
  /\b(?:npm|pnpm|yarn|bun|lerna|nx|cargo|poetry|uv|flutter|dart|vsce|ovsx|deno|jsr)\b[^\n|;&]*\spublish\b/,
  /\b(?:npm|pnpm|yarn|bun)(?:\s+-\S+)*\s+(?:run\s+)?(?:-\S+\s+)*[\w:-]*(?:release|deploy|publish)[\w:-]*/,
  /\bmake\s+[^\n|;&]*(?:release|deploy|publish)/,
  /\b(?:twine|docker|podman|helm|gem|nuget)\b[^\n|;&]*\s(?:upload|push)\b/,
  /\bdocker\b[^\n|;&]*\s--push\b/,
  /\bgit\b[^\n|;&]*\spush\b/,
  /\bgh\b[^\n|;&]*\s(?:release|pr|issue|workflow|repo|secret|variable)\s+(?:create|edit|delete|upload|merge|close|comment|run|set|sync)\b/,
  /\b(?:terraform|tofu|pulumi|cdk|sam|serverless|sls)\b[^\n|;&]*\s(?:apply|up|deploy|destroy)\b/,
  /\b(?:kubectl|helm)\b[^\n|;&]*\s(?:apply|create|delete|install|upgrade|rollout|set)\b/,
  /\b(?:firebase|vercel|netlify|wrangler|fly|flyctl|gcloud|eas|fastlane|goreleaser|semantic-release)\b/,
  /\baws\s+\S+/,
  /^\s*(?:-\s+)?uses:\s*['"]?[^\s'"]*(?:publish|release|deploy|build-push|upload-google-play|changesets)[^\s'"]*/im,
];
// Not proof of anything, but someone has to read the job first.
const REVIEW = [
  [/\$\{\{[^}]*\bsecrets\./, 'uses a secret'],
  [/^\s*(?:contents|packages|id-token|deployments|pages|issues|pull-requests):\s*write\b/m, 'asks for write permission'],
  [/^\s*permissions:\s*write-all\b/m, 'asks for write permission'],
  [/^\s*environment:/m, 'uses a deployment environment'],
  [/\b(?:ssh|scp|rsync|sftp)\s/, 'connects to another machine'],
  [/\bcurl\b[^\n]*(?:\s-X\s*(?:POST|PUT|PATCH|DELETE)|\s(?:-d|--data\S*|-F|-T)\s)/, 'sends data with curl'],
];

const indentOf = (line) => line.length - line.trimStart().length;
const isContent = (line) => line.trim() !== '' && !line.trimStart().startsWith('#');
const unquote = (text) => text.trim().replace(/^(['"])(.*)\1$/, '$2');
const stripComment = (line) => line.replace(/(^|\s)#.*$/, '');

// The lines under a top-level key, without the key's own line.
const section = (lines, key) => {
  const start = lines.findIndex((line) => new RegExp(`^['"]?${key}['"]?:`).test(line));
  if (start === -1) return { inline: '', body: [] };
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => isContent(line) && indentOf(line) === 0);
  return { inline: stripComment(lines[start]).split(':').slice(1).join(':').trim(), body: end === -1 ? rest : rest.slice(0, end) };
};

// A scalar, a [flow, list] or a block list directly under the job.
const jobField = (body, key) => {
  const indent = Math.min(...body.filter(isContent).map(indentOf));
  const at = body.findIndex((line) => indentOf(line) === indent && line.trimStart().startsWith(`${key}:`));
  if (at === -1) return [];
  const inline = stripComment(body[at]).trim().slice(key.length + 1).trim();
  if (inline) return inline.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean);
  const values = [];
  for (const line of body.slice(at + 1)) {
    if (!isContent(line)) continue;
    const item = stripComment(line).trim();
    if (indentOf(line) < indent || (indentOf(line) === indent && !item.startsWith('-'))) break;
    values.push(unquote(item.replace(/^-\s*/, '')));
  }
  return values;
};

/** Jobs of one workflow. A small indentation reader, not a YAML parser: what it cannot read becomes "review". */
export const parseWorkflow = (text) => {
  const lines = text.replace(/\t/g, '  ').split(/\r?\n/);
  const on = section(lines, 'on');
  const events = EVENTS.filter((name) => new RegExp(`(^|[\\s\\[,'"-])${name}($|[\\s\\],:'"])`, 'm').test([on.inline, ...on.body.map(stripComment)].join('\n')));
  const { body } = section(lines, 'jobs');
  const content = body.filter(isContent);
  const indent = content.length ? indentOf(content[0]) : 0;
  const jobs = [];
  for (const line of body) {
    const key = isContent(line) && indentOf(line) === indent && line.match(/^\s*['"]?([\w-]+)['"]?:\s*(?:#.*)?$/);
    if (key) jobs.push({ id: key[1], lines: [] });
    else if (isContent(line) && indentOf(line) <= indent) return { events, jobs: [], unreadable: true };
    else jobs.at(-1)?.lines.push(line);
  }
  return {
    events,
    topLevel: lines.slice(0, lines.findIndex((line) => /^['"]?jobs['"]?:/.test(line))).join('\n'),
    unreadable: jobs.length === 0 || jobs.some((job) => !job.lines.some(isContent)),
    jobs: jobs.map(({ id, lines: own }) => ({
      id,
      text: own.filter(isContent).join('\n'),
      needs: jobField(own, 'needs'),
      runsOn: jobField(own, 'runs-on'),
      uses: jobField(own, 'uses')[0],
    })),
  };
};

const readText = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

/** Verdict of a job together with everything act runs for it: `needs`, local reusable workflows and local actions. */
export const judge = (root, file, id, seen = new Set()) => {
  const key = `${file}#${id}`;
  if (seen.has(key)) return { publishes: [], review: [], blocked: [] };
  seen.add(key);
  const text = readText(path.join(root, file));
  const workflow = text === undefined ? undefined : parseWorkflow(text);
  const job = workflow?.jobs.find((item) => item.id === id);
  if (!job || workflow.unreadable) return { publishes: [], review: [`${key} could not be read`], blocked: [] };

  const publishes = [];
  const review = [];
  const blocked = [];
  const scan = (where, body) => {
    const code = body.split('\n').map(stripComment).join('\n').replace(/\\\n\s*/g, ' ');
    for (const pattern of PUBLISHES) {
      const hit = code.match(pattern);
      if (hit) publishes.push(`${where}: ${hit[0].trim().slice(0, 80)}`);
    }
    for (const [pattern, why] of REVIEW) if (pattern.test(code)) review.push(`${where}: ${why}`);
    for (const [, name] of code.matchAll(/^\s*(?:-\s+)?uses:\s*['"]?([^\s'"]+)/gm)) {
      if (name.startsWith('./')) {
        if (/\.ya?ml$/.test(name)) continue; // a reusable workflow, followed below
        const dir = path.join(root, name);
        const action = readText(path.join(dir, 'action.yml')) ?? readText(path.join(dir, 'action.yaml'));
        if (action === undefined) review.push(`${where}: ${name} could not be read`);
        else if (!seen.has(dir)) {
          seen.add(dir);
          scan(name, action);
        }
      } else if (!/^actions\/(?:checkout|cache|setup-[\w-]+|upload-artifact|download-artifact)(?:\/[\w-]+)?@/.test(name)) {
        review.push(`${where}: runs ${name}`);
      }
    }
  };
  scan(key, job.text);
  for (const [pattern, why] of REVIEW) if (pattern.test(workflow.topLevel)) review.push(`${file}: ${why}`);
  const runner = job.runsOn.join(' ');
  if (/macos|windows|self-hosted/i.test(runner)) blocked.push(`${key} needs ${runner}`);
  else if (runner.includes('${{')) review.push(`${key}: runner is chosen by ${runner}; act skips macOS and Windows`);

  const next = job.needs.map((name) => [file, name]);
  if (job.uses?.startsWith('./')) {
    const called = path.normalize(job.uses);
    const jobs = parseWorkflow(readText(path.join(root, called)) ?? '').jobs;
    if (jobs.length === 0) review.push(`${key}: ${called} could not be read`);
    next.push(...jobs.map((item) => [called, item.id]));
  }
  for (const [nextFile, nextId] of next) {
    const more = judge(root, nextFile, nextId, seen);
    publishes.push(...more.publishes);
    review.push(...more.review);
    blocked.push(...more.blocked);
  }
  return { publishes: [...new Set(publishes)], review: [...new Set(review)], blocked };
};

export const verdictOf = ({ publishes, review, blocked }) => {
  if (publishes.length) return 'publishes';
  if (blocked.length) return 'cannot-run';
  return review.length ? 'review' : 'ok';
};

const say = (text) => console.log(text);
const stop = (text) => {
  console.error(text);
  process.exit(2);
};
const ask = (command, args, options = {}) => {
  const done = spawnSync(command, args, { encoding: 'utf8', ...options });
  return done.status === 0 ? done.stdout.trim() : undefined;
};

// act looks at /var/run/docker.sock; OrbStack, Colima, Rancher and Docker Desktop keep theirs elsewhere.
const dockerHost = () =>
  process.env.DOCKER_HOST || ask('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']) || undefined;

const actrcLines = (root) =>
  [
    path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config'), 'act', 'actrc'),
    path.join(os.homedir(), 'Library', 'Application Support', 'act', 'actrc'),
    path.join(os.homedir(), '.actrc'),
    path.join(root, '.actrc'),
  ].flatMap((file) => (readText(file) ?? '').split('\n').map((line) => line.trim()).filter((line) => line.startsWith('-')));

const workflowsIn = (root) => {
  try {
    return fs.readdirSync(path.join(root, WORKFLOWS)).filter((name) => /\.ya?ml$/.test(name)).sort().map((name) => `${WORKFLOWS}/${name}`);
  } catch {
    return [];
  }
};

const listJobs = (root) => {
  const host = dockerHost();
  say(`act: ${ask('act', ['--version']) ?? 'NOT INSTALLED (https://nektosact.com/installation)'}`);
  say(`docker: ${ask('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout: 15_000 }) ?? 'NOT RUNNING'}${host ? ` at ${host}` : ''}`);
  if (actrcLines(root).some((line) => /^(?:-s|--secret)/.test(line))) say('actrc: passes secrets to every run');
  const hidden = ['.env', '.secrets', '.vars', '.input'].filter((name) => fs.existsSync(path.join(root, name)));
  if (hidden.length) say(`act would load these by itself, run keeps them out: ${hidden.join(', ')}`);
  const files = workflowsIn(root);
  if (files.length === 0) stop(`No workflows in ${path.join(root, WORKFLOWS)}`);
  for (const file of files) {
    const { events, jobs, unreadable } = parseWorkflow(readText(path.join(root, file)) ?? '');
    say(`\n${path.basename(file)} (${events.join(', ') || 'no event act can start'})`);
    if (unreadable) say('  review      could not read its jobs; read the file');
    for (const { id } of unreadable ? [] : jobs) {
      const found = judge(root, file, id);
      const verdict = verdictOf(found);
      const why = { publishes: found.publishes, 'cannot-run': found.blocked, review: found.review, ok: [] }[verdict];
      say(`  ${verdict.padEnd(10)}  ${id}`);
      for (const reason of why.slice(0, 4)) say(`              ${reason}`);
      if (why.length > 4) say(`              and ${why.length - 4} more`);
    }
  }
};

// An image with the missing tools, kept and reused: the name is a hash of what is in it.
const imageWith = (base, packages, env) => {
  const wrong = packages.find((name) => !/^[a-z0-9][a-z0-9+.-]*$/.test(name));
  if (wrong) stop(`Not a Debian package name: ${wrong}`);
  const tag = `run-act:${createHash('sha256').update([base, ...packages].join(' ')).digest('hex').slice(0, 12)}`;
  if (ask('docker', ['image', 'inspect', tag], { env }) !== undefined) return tag;
  say(`Building ${tag}: ${base} plus ${packages.join(', ')}`);
  const built = spawnSync('docker', ['build', '-q', '-t', tag, '-'], {
    env,
    encoding: 'utf8',
    input: `FROM ${base}\nRUN apt-get update && apt-get install -y --no-install-recommends ${packages.join(' ')}\n`,
  });
  if (built.status !== 0) stop(`The image could not be built:\n${built.stderr.trim().split('\n').slice(-8).join('\n')}`);
  return tag;
};

const report = (log, lines) => {
  const steps = new Map();
  const errors = [];
  for (const line of log.split('\n')) {
    let item;
    try {
      item = JSON.parse(line);
    } catch {
      if (line.trim()) errors.push(line);
      continue;
    }
    if (item.level === 'error' && !item.step) errors.push(item.msg);
    if (!item.step) continue;
    const key = `${item.job} > ${item.step}`;
    const step = steps.get(key) ?? { output: [] };
    steps.set(key, step);
    if (item.raw_output) step.output.push(item.msg.trimEnd());
    if (item.stepResult) step.result = item.stepResult;
  }
  for (const [name, { result, output }] of steps) {
    // act's own first and last step; "Complete job" succeeds even when the job failed.
    if (/ > (?:Set up|Complete) job$/.test(name) && result === 'success') continue;
    say(`${(result ?? 'not run').padEnd(10)}  ${name}`);
    if (result === 'failure') {
      if (output.length > lines) say(`    (last ${lines} of ${output.length} lines)`);
      for (const line of output.slice(-lines)) say(`    ${line.slice(0, 300)}`);
    }
  }
  const failed = [...steps.values()].filter(({ result }) => result === 'failure').flatMap(({ output }) => output).join('\n');
  const missing = [...new Set([...failed.matchAll(/([\w.+-]+): (?:command )?not found/g)].map((hit) => hit[1]))];
  if (missing.length) say(`Not in the image, if the failed step needs it: ${missing.slice(0, 5).join(', ')} (--with <package>)`);
  const noGit = /not located inside a git repository|unable to get git/;
  if (errors.some((line) => noGit.test(line))) say('note: act could not read the git details of this repo; it matters only to steps that use the branch, tag or commit.');
  for (const line of [...new Set(errors)].filter((text) => !noGit.test(text)).slice(0, 6)) say(`act: ${line.slice(0, 300)}`);
};

const runJob = (root, name, id, options) => {
  const file = name.includes('/') ? path.normalize(name) : `${WORKFLOWS}/${name}`;
  const workflow = parseWorkflow(readText(path.join(root, file)) ?? stop(`No such workflow: ${file}`));
  const job = workflow.jobs.find((item) => item.id === id) ?? stop(`No job "${id}" in ${file}`);
  const found = judge(root, file, id);
  const verdict = verdictOf(found);
  if (verdict === 'publishes') stop(`Refused, this can change something outside the container:\n  ${found.publishes.join('\n  ')}`);
  if (verdict === 'cannot-run') stop(`act cannot run this: ${found.blocked.join('; ')}`);
  if (verdict === 'review' && !options.reviewed) stop(`Read the job first, then add --reviewed:\n  ${found.review.join('\n  ')}`);
  if (ask('act', ['--version']) === undefined) stop('act is not installed: https://nektosact.com/installation');
  const host = dockerHost();
  const env = { ...process.env, ...(host && { DOCKER_HOST: host }) };
  if (ask('docker', ['info'], { env, timeout: 15_000 }) === undefined) stop('Docker is not running.');
  const rc = actrcLines(root);
  if (!options.secrets && rc.some((line) => /^(?:-s|--secret)/.test(line))) stop('An actrc file passes secrets to every run. Ask the user, then add --secrets.');

  const event = options.event ?? workflow.events[0] ?? stop('act cannot start this workflow; name an --event.');
  const args = [event, '-W', file, '-j', id, '--json', '--rm', '--pull=false', '--container-options', '--init'];
  if (!options.secrets) for (const flag of ['--env-file', '--secret-file', '--var-file', '--input-file']) args.push(flag, os.devNull);
  if (!options.docker) args.push('--container-daemon-socket', '-');
  for (const value of options.matrix ?? []) args.push('--matrix', value);
  const label = job.runsOn.find((value) => /^ubuntu-/.test(value)) ?? 'ubuntu-latest';
  const mapped = rc.map((line) => line.match(/^(?:-P|--platform)[ =](\S+?)=(\S+)/)).findLast((hit) => hit?.[1] === label)?.[2];
  const base = mapped ?? `catthehacker/ubuntu:act-${label.slice('ubuntu-'.length)}`;
  const packages = (options.with ?? '').split(',').map((text) => text.trim()).filter(Boolean).sort();
  if (packages.length || !mapped) args.push('-P', `${label}=${packages.length ? imageWith(base, packages, env) : base}`);

  const logFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'run-act-')), 'act.log');
  const started = Date.now();
  const handle = fs.openSync(logFile, 'w');
  const { status } = spawnSync('act', args, { cwd: root, env, stdio: ['ignore', handle, handle] });
  fs.closeSync(handle);
  report(fs.readFileSync(logFile, 'utf8'), Number(options.lines));
  say(`\n${status === 0 ? 'PASSED' : 'FAILED'} ${path.basename(file)} ${id} in ${Math.round((Date.now() - started) / 1000)}s. Full log: ${logFile}`);
  process.exitCode = status === 0 ? 0 : 1;
};

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string', default: '.' },
      docker: { type: 'boolean' },
      event: { type: 'string' },
      lines: { type: 'string', default: '40' },
      matrix: { type: 'string', multiple: true },
      reviewed: { type: 'boolean' },
      secrets: { type: 'boolean' },
      with: { type: 'string' },
    },
  });
  const [command, ...rest] = positionals;
  const root = path.resolve(values.dir);
  if (command === 'jobs' && rest.length === 0) listJobs(root);
  else if (command === 'run' && rest.length === 2) runJob(root, rest[0], rest[1], values);
  else stop('Usage: node act.mjs jobs | run <workflow.yml> <job> [--event e] [--with pkg,pkg] [--reviewed] [--docker] [--secrets]');
}
