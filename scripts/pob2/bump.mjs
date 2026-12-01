// One-command PoB2 bump: sync -> verify -> rebuild generated data -> regenerate oracles. Stops on the first failure.
// Usage: node scripts/pob2/bump.mjs --commit <sha> [--tests-image <ref@sha256:..>] [--dry-run]
// Never edits vendor/pob2 by hand; sync.mjs is the only writer. See docs/POB2-SYNC.md.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTestsImageRef } from './lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Parse and validate argv (without node/script). Throws Error with a user-facing message. */
export function parseArgs(argv) {
  const out = { commit: undefined, testsImage: undefined, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--commit' || a === '--tests-image') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value.`);
      if (a === '--commit') out.commit = v;
      else out.testsImage = v;
    } else throw new Error(`Unknown argument: ${a}`);
  }
  if (out.commit === undefined) throw new Error('--commit <sha> is required (the release tag commit; see docs/POB2-SYNC.md).');
  if (!/^[0-9a-f]{7,40}$/i.test(out.commit)) throw new Error('--commit needs a hex sha (7-40 chars).');
  if (out.testsImage !== undefined && !isTestsImageRef(out.testsImage)) {
    throw new Error('--tests-image needs <image>@sha256:<64 hex>.');
  }
  return out;
}

/** Ordered steps as {label, cmd, args}. Pure: no I/O. */
export function buildPlan({ commit, testsImage }) {
  const sync = ['scripts/pob2/sync.mjs', '--commit', commit];
  if (testsImage !== undefined) sync.push('--tests-image', testsImage);
  return [
    { label: 'sync vendor/pob2', cmd: 'node', args: sync },
    { label: 'verify vendor/pob2', cmd: 'node', args: ['scripts/pob2/verify.mjs'] },
    { label: 'rebuild generated data', cmd: 'npm', args: ['run', 'build:pob', '-w', '@poe2/data'] },
    // run.test.mjs fails when an oracle's pinCommit differs from PIN.json.
    { label: 'regenerate oracles', cmd: 'node', args: ['scripts/pob2/run.mjs', '--oracle'] },
  ];
}

/** Reminders printed after a successful bump. */
export function buildReminders(pin) {
  return [
    `Engine lock: node apps/web/scripts/fetch-pob-calc.mjs --update <tag> (its pinCommit must equal ${pin.commit}), then redeploy services/pob-engine.`,
    'gitleaks: vendor/pob2/PIN.json (sha256 of PoEAPI.lua) and Spectres.lua trip false positives; fingerprints include the commit sha, so after committing add the new <commit>:<path>:<rule>:<line> lines to .gitleaksignore (same reason comment as the existing entries).',
    'Review: git diff --stat vendor/pob2/PIN.json packages/data/generated; npx vitest run -u in packages/core if a golden moves (commit the *.expected.json with the cause).',
  ];
}

const fmt = (s) => `${s.cmd} ${s.args.join(' ')}`;

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const plan = buildPlan(opts);
  plan.forEach((s, i) => console.log(`${i + 1}. ${s.label}: ${fmt(s)}`));
  if (opts.dryRun) {
    console.log('(dry run: nothing executed)');
    return;
  }
  for (const s of plan) {
    console.log(`\n== ${s.label} ==`);
    const r = spawnSync(s.cmd, s.args, { cwd: ROOT, stdio: 'inherit' });
    if (r.status !== 0) {
      console.error(`\nStopped: "${s.label}" failed (exit ${r.status ?? r.signal}).`);
      process.exit(r.status ?? 1);
    }
  }
  const pin = JSON.parse(readFileSync(join(ROOT, 'vendor/pob2/PIN.json'), 'utf8'));
  console.log(`\nPinned: ${pin.commit} (PoB ${pin.manifestVersion}, tree ${pin.latestTreeVersion}, ${pin.commitDate})`);
  for (const r of buildReminders(pin)) console.log(`- ${r}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
