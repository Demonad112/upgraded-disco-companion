import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodePobCode, spliceStats } from './resave.mjs';

const original = '<Build>\n\t\t<PlayerStat stat="A" value="1"/>\n\t\t<PlayerStat stat="B" value="2"/>\n\t\t<Buffs/>\n</Build>';

test('spliceStats replaces only the stat block', () => {
  const saved = '<Build><PlayerStat stat="A" value="9"/><MinionStat stat="M" value="3"/></Build><X/>';
  const out = spliceStats(original, saved);
  assert.equal(out, '<Build>\n\t\t<PlayerStat stat="A" value="9"/>\n\t\t<MinionStat stat="M" value="3"/>\n\t\t<Buffs/>\n</Build>');
});

test('spliceStats refuses a document without stats or with a split block', () => {
  assert.throws(() => spliceStats('<Build/>', '<PlayerStat stat="A" value="1"/>'));
  assert.throws(() => spliceStats('<PlayerStat stat="A" value="1"/><Buffs/><PlayerStat stat="B" value="1"/>', '<PlayerStat stat="A" value="1"/>'));
});

test('encodePobCode is url-safe base64 of a zlib stream', () => {
  assert.match(encodePobCode('<PathOfBuilding2>' + 'x'.repeat(200) + '</PathOfBuilding2>'), /^[A-Za-z0-9_-]+=*$/);
});
