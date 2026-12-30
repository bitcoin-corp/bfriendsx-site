// The real handlers, with a made-up secret, made-up identities and a stand-in for the claims table that keeps its own rule about networks.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { signSession } from '@bwalletx/connect/server';
const SECRET = 'made-up-secret-for-tests-only-0123456789'; Object.assign(process.env, { BWALLETX_SESSION_SECRET: SECRET, SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_KEY: 'made-up' });
const invite = (await import('../api/invite.js')).default, claims = (await import('../api/claims.js')).default;
const ANA = '02' + 'a'.repeat(64), BEN = '03' + 'b'.repeat(64);
const call = async (h, me, method, body, query = {}) => { const o = { status: 200 }, res = { setHeader() {}, status(c) { o.status = c; return res; }, json(j) { o.json = j; return res; }, end() { return res; } };
  await h({ method, url: '/', query, body, headers: { origin: 'https://bfriendsx.com', cookie: me ? `__Host-bwx_session=${await signSession({ sub: me }, { secret: SECRET })}` : '' } }, res); return o; };
const rule = (file) => readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8').match(/check \(network in \((.*?)\)\)/)[1].split(',').map((s) => s.trim().slice(1, -1));
const table = (networks) => { const rows = []; globalThis.fetch = async (u, i = {}) => { assert.ok(String(u).startsWith('https://db.example/')); if (i.method !== 'POST') return Response.json(rows); const r = JSON.parse(i.body);
  if (!networks.includes(r.network)) return Response.json({ code: '23514', message: 'violates check constraint' }, { status: 400 }); rows.push({ ...r, claimed_at: r.invited_at }); return new Response(null, { status: 201 }); }; return rows; };
const make = async (network, name = 'Ben Okoro') => (await call(invite, ANA, 'POST', { friends: [{ name, network }] })).json.links; const token = (l) => l.url.split('/i/')[1];

test('phone invites: a name and a network in, a link out, no number even from an old page', async () => {
  const [l] = await make('phone'); assert.deepEqual([l.name, l.network], ['Ben Okoro', 'phone']);
  assert.deepEqual((await call(invite, null, 'GET', null, { t: token(l) })).json, { from: ANA, fromName: null, name: 'Ben Okoro', network: 'phone', at: (await call(invite, null, 'GET', null, { t: token(l) })).json.at });
  for (const n of ['07700 900123', 'ben@example.com']) assert.equal((await make('phone', n))[0].name, 'A phone contact');
  assert.deepEqual(await make('myspace'), []);
});
test('before 005 a phone claim fails and says so; the others carry on', async () => {
  const rows = table(rule('004_claims_link.sql')), t = token((await make('phone'))[0]);
  const r = await call(claims, BEN, 'POST', { t }); assert.equal(r.status, 503); assert.equal(r.json.notYet, true); assert.match(r.json.error, /can’t be recorded yet/); assert.equal(rows.length, 0);
  for (const n of ['x', 'facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'telegram']) assert.deepEqual((await call(claims, BEN, 'POST', { t: token((await make(n))[0]) })).json, { claimed: true }, n);
  assert.equal(rows.length, 7);
});
test('after 005 it is recorded, and the friend who sent it sees it', async () => {
  table(rule('005_claims_phone_bluesky.sql')); assert.deepEqual((await call(claims, BEN, 'POST', { t: token((await make('phone'))[0]) })).json, { claimed: true });
  assert.deepEqual((await call(claims, ANA, 'GET')).json.claims.map((c) => [c.name, c.network]), [['Ben Okoro', 'phone']]);
});
test('any other trouble with the table is still "try again"', async () => {
  const t = token((await make('phone'))[0]); for (const r of [() => Response.json({ code: '23505' }, { status: 409 }), () => new Response('<html>', { status: 502 })]) { globalThis.fetch = async () => r(); const o = await call(claims, BEN, 'POST', { t }); assert.equal(o.status, 502); assert.deepEqual(o.json, { error: 'Could not record that. Try again.' }); }
});
test('Bluesky goes the same way: made, refused before 005, recorded after', async () => {
  const [l] = await make('bluesky'); assert.deepEqual([l.name, l.network], ['Ben Okoro', 'bluesky']); assert.equal((await make('bluesky', '07700 900123'))[0].name, 'A Bluesky contact');
  table(rule('004_claims_link.sql')); assert.equal((await call(claims, BEN, 'POST', { t: token(l) })).status, 503);
  table(rule('005_claims_phone_bluesky.sql')); assert.deepEqual((await call(claims, BEN, 'POST', { t: token(l) })).json, { claimed: true });
});
test('005 only adds to the rule before it', () => assert.deepEqual(rule('005_claims_phone_bluesky.sql'), [...rule('004_claims_link.sql'), 'phone', 'bluesky']));
test('answers say whose they are, so a page can drop one that came back late', async () => {
  table(rule('005_claims_phone_bluesky.sql')); assert.equal((await call(invite, ANA, 'POST', { friends: [{ name: 'Ben', network: 'x' }] })).json.from, ANA); assert.equal((await call(claims, BEN, 'GET')).json.from, BEN);
});
test('the server refuses what the page refuses, before it cuts a long name', async () => { for (const n of ['sam (at) example.com', 'sam at example dot com', 'sam@example', '0770x0900x123', Buffer.from('sam@example.com').toString('base64'), 'Ana '.repeat(19) + '07700900123']) assert.equal((await make('phone', n))[0].name, 'A phone contact', n); });
test('005 can’t leave the table without a rule, or wait long for it', () => {
  const sql = readFileSync(new URL('../migrations/005_claims_phone_bluesky.sql', import.meta.url), 'utf8'), code = sql.replace(/^--.*$/gm, '').trim();
  assert.match(code, /^begin;\s*set local lock_timeout = '\d+s';/); assert.match(code, /commit;$/); assert.equal(code.match(/alter table/g).length, 1); assert.match(sql, /leave this one in place/); assert.doesNotMatch(sql, /undo/i);
});
test('a long name cut at a space comes back as the page will look for it', async () => {
  const long = 'The Northern Counties Allotment and Leisure Gardeners Association Committee for the Whole Region', page = long.slice(0, 80).trim(); assert.ok(long.slice(0, 80) !== page || long[80] === ' ', 'the cut falls at a space');
  for (const n of [long, long.slice(0, 80), page, 'x'.repeat(79) + ' y']) { const [l] = await make('phone', n); assert.equal(l.name, n.slice(0, 80).trim()); assert.ok(l.name.length <= 80); }
});
