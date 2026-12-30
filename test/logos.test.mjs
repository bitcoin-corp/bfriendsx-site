import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync, readdirSync } from 'node:fs'; import { createHash } from 'node:crypto';
const at = (p) => new URL('../' + p, import.meta.url), read = (p) => readFileSync(at(p), 'utf8');
const both = async () => { const s = read('networks.js'), as = (v) => import('data:text/javascript,' + encodeURIComponent(s.replace(/ICONS = \w+;/, `ICONS = ${v};`))); assert.equal(s.match(/ICONS = (true|false);/g).length, 1); return [await as(true), await as(false)]; };
test('one setting: icons beside names, or no icon at all', async () => {
  const [on, off] = await both(), files = readdirSync(at('logos')).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)).sort();
  assert.deepEqual(Object.keys(on.NAME).filter((n) => on.icon(n)).sort(), files); assert.ok(Object.keys(off.NAME).every((n) => off.icon(n) === '')); assert.equal(on.icon('youtube') + on.icon('tiktok') + on.icon('x"><b>'), '');
  for (const f of ['friends.html', 'friends.js', 'friends-bluesky.js', 'invite.html', 'index.html', 'friends.css', 'friends-list.css']) assert.doesNotMatch(read(f), /logos\/|'(bs|ig|tg|tt|yt)'/, `${f}: icons only come through networks.js`);
});
test('nothing in an icon but the drawing', () => {
  for (const f of readdirSync(at('logos')).filter((x) => x.endsWith('.svg'))) { const s = read(`logos/${f}`); assert.doesNotMatch(s, /<script|<foreignObject|<image|<use|<style|<a[\s>]|<animate|<set[\s>]|\son\w+\s*=|javascript:|data:|<!ENTITY|<!DOCTYPE|@import|url\((?!#)|href\s*=\s*["'](?!#)/i, f); assert.deepEqual((s.match(/https?:\/\/[^"\s]+/g) ?? []).filter((u) => !/^http:\/\/www\.w3\.org\/(2000\/svg|1999\/xlink)$/.test(u) && u !== 'https://sketchapp.com'), [], f); }
  assert.equal(createHash('sha256').update(readFileSync(at('logos/telegram.svg'))).digest('hex'), '54842d414c100f0110f90caf09ff58cd0d229629820e4576bd70befca88befd5', 'Telegram’s own file, unchanged');
});
test('icons off: white words on every tile are at least 4.5 to 1', () => {
  const light = (h) => { const c = (h.length === 4 ? [...h.slice(1)].map((x) => x + x) : h.slice(1).match(/../g)).map((x) => parseInt(x, 16) / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const tiles = [...read('friends-list.css').matchAll(/\[data-tile=(\w+)\]\{background:(#\w+)\}/g)]; assert.deepEqual(tiles.map((t) => t[1]), ['bluesky', 'facebook', 'instagram', 'linkedin', 'telegram', 'x']);
  for (const [, n, c] of tiles) assert.ok(1.05 / (light(c) + 0.05) >= 4.5, `${n} ${c}`);
});
