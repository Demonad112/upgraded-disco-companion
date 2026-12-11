// Re-saves PoB2 export codes through the pinned headless PoB (what the desktop app does on Save), so the PlayerStats a
// code carries are the ones that PoB version computes. Needed after a calc-changing bump: the reference codes were
// written by an older PoB and `pob2:oracle` can no longer reproduce their stored stats.
//
//   node scripts/pob2/resave.mjs <name>...     rewrite packages/core/test/reference/<name>/code.txt in place
//   node scripts/pob2/resave.mjs --all
//
// code -> XML (@poe2/core) -> tools/pob2/resave.lua (PoB's own SaveDB) -> only the <PlayerStat>/<MinionStat>/
// <FullDPSSkill> block is taken from it and spliced into the ORIGINAL XML -> zlib deflate -> PoB base64 (+ -> -, / -> _).
// A full SaveDB round-trip is not used as the code: PoB prunes empty skill groups and renumbers mainSocketGroup, which
// would change the character the fixtures describe.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';
import { FIXTURES, ROOT, referenceCodes } from './run.mjs';

export function encodePobCode(xml) {
  return deflateSync(Buffer.from(xml, 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

export async function resave(code) {
  const core = join(ROOT, 'packages', 'core', 'dist', 'index.js');
  if (!existsSync(core)) throw new Error('packages/core/dist missing: run npm run build -w @poe2/core');
  const { decodePobExport } = await import(pathToFileURL(core).href);
  const xml = await decodePobExport(code.trim());
  const r = spawnSync('luajit', ['tools/pob2/resave.lua'], {
    cwd: ROOT, env: { ...process.env, POB2_ROOT: ROOT }, input: xml, maxBuffer: 1 << 28, encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`resave.lua exited ${r.status}:\n${(r.stderr ?? '').split('\n').slice(-15).join('\n')}`);
  return encodePobCode(spliceStats(xml, r.stdout));
}

const STAT = /<(?:PlayerStat|MinionStat|FullDPSSkill)\b[^>]*\/>/g;

/** `original` with its contiguous stat block replaced by the stat elements of `saved`. */
export function spliceStats(original, saved) {
  const old = [...original.matchAll(STAT)];
  const fresh = [...saved.matchAll(STAT)].map((m) => m[0]);
  if (!old.length || !fresh.length) throw new Error('no PlayerStat block in the original or the re-saved XML');
  const start = old[0].index;
  const last = old[old.length - 1];
  const end = last.index + last[0].length;
  if (/<(?!\/?(?:PlayerStat|MinionStat|FullDPSSkill)\b)[A-Za-z]/.test(original.slice(start, end))) {
    throw new Error('the stat elements of the original are not one contiguous block');
  }
  return original.slice(0, start) + fresh.join('\n\t\t') + original.slice(end);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const files = args.includes('--all') ? referenceCodes() : args.map((n) => join(FIXTURES, n, 'code.txt'));
  if (!files.length) throw new Error('usage: node scripts/pob2/resave.mjs <name>... | --all');
  for (const f of files) {
    const out = await resave(readFileSync(f, 'utf8'));
    writeFileSync(f, out + '\n');
    console.log(`resaved ${f}`);
  }
}
