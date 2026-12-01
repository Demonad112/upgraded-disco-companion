import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPlan, buildReminders, parseArgs } from './bump.mjs';

const IMG = `ghcr.io/org/img@sha256:${'a'.repeat(64)}`;

test('commit is required and must be hex 7-40', () => {
  assert.throws(() => parseArgs([]), /--commit/);
  assert.throws(() => parseArgs(['--commit']), /needs a value/);
  assert.throws(() => parseArgs(['--commit', 'xyz1234']), /hex sha/);
  assert.throws(() => parseArgs(['--commit', 'abc12']), /hex sha/);
  assert.throws(() => parseArgs(['--commit', 'a'.repeat(41)]), /hex sha/);
  assert.equal(parseArgs(['--commit', 'abc1234']).commit, 'abc1234');
});

test('tests image must be pinned by digest; unknown args rejected', () => {
  assert.throws(() => parseArgs(['--commit', 'abc1234', '--tests-image', 'img:latest']), /sha256/);
  assert.throws(() => parseArgs(['--commit', 'abc1234', '--nope']), /Unknown/);
  const o = parseArgs(['--commit', 'abc1234', '--tests-image', IMG, '--dry-run']);
  assert.deepEqual(o, { commit: 'abc1234', testsImage: IMG, dryRun: true });
});

test('plan order: sync, verify, build:pob, oracle', () => {
  const plan = buildPlan({ commit: 'abc1234' });
  assert.deepEqual(plan.map((s) => `${s.cmd} ${s.args.join(' ')}`), [
    'node scripts/pob2/sync.mjs --commit abc1234',
    'node scripts/pob2/verify.mjs',
    'npm run build:pob -w @poe2/data',
    'node scripts/pob2/run.mjs --oracle',
  ]);
});

test('tests image is forwarded to sync only', () => {
  const plan = buildPlan({ commit: 'abc1234', testsImage: IMG });
  assert.deepEqual(plan[0].args, ['scripts/pob2/sync.mjs', '--commit', 'abc1234', '--tests-image', IMG]);
  assert.ok(!plan.slice(1).some((s) => s.args.includes(IMG)));
});

test('reminders name the engine lock, redeploy and gitleaks', () => {
  const text = buildReminders({ commit: 'deadbeef' }).join('\n');
  assert.match(text, /fetch-pob-calc\.mjs --update/);
  assert.match(text, /deadbeef/);
  assert.match(text, /services\/pob-engine/);
  assert.match(text, /gitleaksignore/);
});
