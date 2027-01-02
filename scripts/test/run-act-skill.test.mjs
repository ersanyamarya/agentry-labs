// The run-act skill must never start a job that publishes, also when the publish step is behind another job or file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { judge, parseWorkflow, verdictOf } from '../../skills/run-act/scripts/act.mjs';

const SCRIPT = fileURLToPath(new URL('../../skills/run-act/scripts/act.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'run-act-test-'));
after(() => rmSync(root, { recursive: true, force: true }));

const put = (file, text) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const workflow = (jobs, top = 'on: push') => `${top}\njobs:\n${jobs}`;
const job = (id, step, extra = '') => `  ${id}:\n    runs-on: ubuntu-latest\n${extra}    steps:\n      - ${step}\n`;
const verdict = (text, id = 'a') => {
  put('.github/workflows/t.yml', text);
  return verdictOf(judge(root, '.github/workflows/t.yml', id));
};

test('plain checks are ok', () => {
  for (const step of ['run: npm test', 'uses: actions/checkout@v5', 'run: npm run build # then publish by hand', 'run: git diff --exit-code', 'run: npm test -- release.test.js', 'run: docker build .']) {
    assert.equal(verdict(workflow(job('a', step))), 'ok', step);
  }
});

test('commands and actions that change something online are refused', () => {
  for (const step of [
    'run: npm publish --provenance',
    'run: pnpm -r publish',
    'run: npm run deploy:prod',
    'run: |\n          cargo \\\n            publish',
    'run: pnpm --filter app publish',
    'run: pnpm -r run release',
    'run: make deploy',
    'run: git push origin main',
    'run: git -C out push',
    'run: gh release create v1',
    'run: docker push me/app',
    'run: docker buildx build . --push',
    'run: terraform apply -auto-approve',
    'run: kubectl -n web apply -f k8s',
    'run: terraform -chdir=infra apply',
    'run: aws s3 sync dist s3://site',
    'uses: softprops/action-gh-release@v2',
    'uses: docker/build-push-action@v6',
    'uses: actions/deploy-pages@v4',
  ]) {
    assert.equal(verdict(workflow(job('a', step))), 'publishes', step);
  }
});

test('a secret, write access, a third-party action or a matrix runner needs a look', () => {
  assert.equal(verdict(workflow(job('a', 'run: echo ${{ secrets.KEY }}'))), 'review');
  assert.equal(verdict(workflow(job('a', 'uses: someone/thing@v1'))), 'review');
  assert.equal(verdict(workflow(job('a', 'run: ls', '    permissions:\n      contents: write\n'))), 'review');
  assert.equal(verdict(workflow(job('a', 'run: ls'), 'on: push\npermissions: write-all')), 'review');
  assert.equal(verdict(workflow('  a:\n    runs-on: ${{ matrix.os }}\n    steps:\n      - run: ls\n')), 'review');
});

test('a publish step behind needs, a reusable workflow or a local action counts', () => {
  const publish = job('p', 'run: npm publish');
  for (const needs of ['    needs: p\n', '    needs: [p]\n', '    needs:\n      - p\n', '    needs:\n    - p\n']) {
    assert.equal(verdict(workflow(publish + job('a', 'run: ls', needs))), 'publishes', needs);
  }
  put('.github/workflows/called.yml', workflow(publish, 'on: workflow_call'));
  assert.equal(verdict(workflow('  a:\n    uses: ./.github/workflows/called.yml\n')), 'publishes');
  put('tools/ship/action.yml', 'runs:\n  using: composite\n  steps:\n    - run: npm publish\n      shell: bash\n');
  assert.equal(verdict(workflow(job('a', 'uses: ./tools/ship'))), 'publishes');
  assert.equal(verdict(workflow(job('a', 'uses: ./tools/gone'))), 'review');
});

test('what cannot be read or run is never ok', () => {
  assert.equal(verdict('on: push\njobs: { a: { runs-on: ubuntu-latest, steps: [{ run: npm publish }] } }\n'), 'review');
  assert.equal(verdict(workflow('  a: { runs-on: ubuntu-latest, steps: [{ run: npm publish }] }\n')), 'review');
  assert.equal(verdict(workflow('  a:\n    runs-on: macos-latest\n    steps:\n      - run: ls\n')), 'cannot-run');
  assert.equal(verdict(workflow(job('a', 'run: ls', '    needs: gone\n'))), 'review');
});

test('events are found in every way to write them', () => {
  for (const on of ['on: pull_request', 'on: [push, pull_request]', 'on:\n  pull_request:\n    paths: ["a"]', '"on":\n  - pull_request']) {
    assert.ok(parseWorkflow(workflow(job('a', 'run: ls'), on)).events.includes('pull_request'), on);
  }
});

test('run refuses a publishing job with exit 2, also with --reviewed and --secrets', () => {
  put('.github/workflows/t.yml', workflow(job('a', 'run: npm publish')));
  const run = spawnSync(process.execPath, [SCRIPT, 'run', 't.yml', 'a', '--dir', root, '--reviewed', '--secrets'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /Refused/);
});
