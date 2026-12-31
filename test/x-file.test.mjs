// Made-up archives only, with made-up numbers. Nothing here asks X for anything.
import test from 'node:test'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { signSession } from '@bwalletx/connect/server'; import { friends } from '../lib/flick/index.js'; import { isX, xPeople, zipList } from '../lib/flick/x-file.js';
import { place, postLink } from '../friends-x.js';
const f = (path, text) => ({ path, size: text.length, text: async () => text });
const list = (what, ids, part = 0) => `window.YTD.${what}.part${part} = ` + JSON.stringify(ids.map((accountId) => ({ [what]: { accountId, userLink: `https://twitter.com/intent/user?user_id=${accountId}` } })), null, 2);
const num = (i) => String(9000000000000000000n + BigInt(i));
test('today’s archive: both lists, once each, with our own link made from the number', async () => {
  const p = await friends([f('data/follower.js', list('follower', ['11', '12'])), f('data/following.js', list('following', ['12', '13'])), f('data/tweets.js', 'window.YTD.tweets.part0 = []')]);
  assert.deepEqual(p.map((x) => [x.key, x.relation, x.name]), [['11', 'follower', 'X user 11'], ['12', 'mutual', 'X user 12'], ['13', 'following', 'X user 13']]); assert.equal(p[0].url, 'https://x.com/intent/user?user_id=11');
});
test('an older archive: files at the top, no links in them, and lists in numbered parts', async () => {
  const old = 'window.YTD.follower.part0 = [ {\n  "follower" : {\n    "accountId" : "21"\n  }\n} ]'; assert.ok(isX(['follower.js']));
  assert.deepEqual((await friends([f('follower.js', old), f('x/data/follower-part1.js', list('follower', ['22'], 1))])).map((x) => x.key), ['21', '22']);
});
test('only plain numbers are taken, whatever the file says', async () => {
  const bad = 'window.YTD.follower.part0 = ' + JSON.stringify([{ follower: { accountId: '1"><img>', userLink: 'javascript:alert(1)' } }, { follower: { accountId: { a: 1 } } }, null, 5, { follower: null }, { follower: { accountId: '31', userLink: 'javascript:alert(1)' } }]);
  assert.deepEqual((await friends([f('data/follower.js', bad)])).map((x) => [x.key, x.url]), [['31', 'https://x.com/intent/user?user_id=31']]);
});
test('nobody in it, a broken list and no lists at all are told apart', async () => {
  const of = async (...x) => { const r = await xPeople(x, friends); return [r.people.length, r.lists, r.broken]; };
  assert.deepEqual(await of(f('data/follower.js', list('follower', [])), f('data/following.js', list('following', []))), [0, 2, 0]); assert.deepEqual(await of(f('data/follower.js', list('follower', ['1', '2']).slice(0, -20))), [0, 1, 1]); assert.deepEqual(await of(f('data/tweets.js', '')), [0, 0, 0]);
  assert.ok(!isX(['friends.json', 'Connections.csv', 'result.json', 'contacts.vcf', '__MACOSX/data/._follower.js']));
});
test('a real .zip: only its list of contents and the two lists are read', async () => {
  const d = mkdtempSync(join(tmpdir(), 'bfx-')); try {
    mkdirSync(join(d, 'data/tweets_media'), { recursive: true }); const ids = Array.from({ length: 5000 }, (_, i) => num(i));
    writeFileSync(join(d, 'data/follower.js'), list('follower', ids)); writeFileSync(join(d, 'data/following.js'), list('following', ids.slice(0, 10))); writeFileSync(join(d, 'data/tweets_media/a.jpg'), Buffer.alloc(3e6, 7));
    execFileSync('zip', ['-q', '-0', 'a.zip', 'data/tweets_media/a.jpg'], { cwd: d }); execFileSync('zip', ['-q', 'a.zip', 'data/follower.js', 'data/following.js'], { cwd: d });
    const blob = new Blob([readFileSync(join(d, 'a.zip'))]); let read = 0; const spy = { size: blob.size, slice: (a, b) => { read += b - a; return blob.slice(a, b); } };
    const inside = await zipList(spy); assert.deepEqual(inside.map((x) => x.path).sort(), ['data/follower.js', 'data/following.js', 'data/tweets_media/a.jpg']);
    const r = await xPeople(inside, friends); assert.equal(r.people.length, 5000); assert.equal(r.people.filter((x) => x.relation === 'mutual').length, 10); assert.ok(read < 1e6, `read ${read} of ${blob.size}`);
    assert.equal(await zipList(new Blob(['not a zip at all, only some words in a file'])), null); assert.equal(await zipList(blob.slice(0, 5000)), null);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
test('the post is X’s own page with the words in it', () => { const u = new URL(postLink('a & b', 'https://bfriendsx.com/i/x')); assert.equal(u.origin + u.pathname, 'https://x.com/intent/tweet'); assert.equal(u.searchParams.get('text'), 'a & b'); assert.equal(u.searchParams.get('url'), 'https://bfriendsx.com/i/x'); });
test('a list too long for a day carries on tomorrow', () => {
  assert.equal(place(5000, 10000, 'd1', { day: 'd0', from: 0, to: 9 }), 0); assert.equal(place(25000, 10000, 'd1', null), 0); const s = { day: 'd1', from: 0, to: 10000 };
  assert.equal(place(25000, 10000, 'd1', s), 0); assert.equal(place(25000, 10000, 'd2', s), 10000); assert.equal(place(25000, 10000, 'd2', { day: 'd1', from: -1, to: 'x' }), 0);
});

// ── the server's side ──
const SECRET = 'made-up-secret-for-tests-only-0123456789'; Object.assign(process.env, { BWALLETX_SESSION_SECRET: SECRET, SUPABASE_URL: 'https://db.example', SUPABASE_SERVICE_KEY: 'made-up' });
const onb = (await import('../api/onb.js')).default, claims = (await import('../api/claims.js')).default, { seal } = await import('../api/invite.js'); const ANA = '02' + 'a'.repeat(64), BEN = '03' + 'b'.repeat(64);
const call = async (h, me, method, body, origin = 'https://bfriendsx.com') => { const o = { status: 200 }, res = { setHeader() {}, status(c) { o.status = c; return res; }, json(j) { o.json = j; return res; }, end() { return res; } };
  await h({ method, url: '/', query: {}, body, headers: { origin, cookie: me ? `__Host-bwx_session=${await signSession({ sub: me }, { secret: SECRET })}` : '' } }, res); return o; };
/** Counts as migrations/006 does. */
const base = (linked, on = true) => { const rows = new Map(), sent = []; globalThis.fetch = async (u, i = {}) => { u = decodeURIComponent(String(u)); sent.push(u + (i.body ?? ''));
  if (u.includes('rpc/bfriendsx_check')) { if (!on) return Response.json({}, { status: 404 }); const p = JSON.parse(i.body), k = p.p_who + p.p_list; if (rows.has(k)) return Response.json(true); let n = p.p_n; for (const [x, v] of rows) if (x.startsWith(p.p_who)) n += v; if (n > p.p_most) return Response.json(false); rows.set(k, p.p_n); return Response.json(true); }
  const ids = u.match(/in\.\((.*?)\)/)[1].split(','); assert.match(u, /select=account_id,handle$/); return Response.json(ids.filter((x) => linked[x]).map((x) => ({ account_id: x, handle: linked[x], identity_key: 'never' }))); }; return { rows, sent }; };
const ids = (a, n) => Array.from({ length: n }, (_, i) => num(a + i));
test('who’s here: the number and the handle, and no wallet key', async () => { base({ [num(3)]: 'ana_example' }); const r = await call(onb, ANA, 'POST', { x: ids(0, 5) }); assert.deepEqual(r.json, { x: { [num(3)]: { handle: 'ana_example' } } }); });
test('10,000 different numbers a day; the same list again, in any order, is free; another wallet has its own', async () => {
  const { sent } = base({}); for (const k of [0, 5000]) assert.equal((await call(onb, ANA, 'POST', { x: ids(k, 5000) })).status, 200);
  assert.equal((await call(onb, ANA, 'POST', { x: ids(0, 5000).reverse() })).status, 200); const no = await call(onb, ANA, 'POST', { x: ['77'] }); assert.equal(no.status, 429); assert.equal(no.json.x, undefined); assert.equal((await call(onb, BEN, 'POST', { x: ['77'] })).status, 200);
  for (const s of sent.filter((x) => x.includes('rpc/'))) assert.ok(!s.includes(ANA) && !/90000000/.test(s), 'neither the wallet nor a number is given to be kept');
});
test('no counting, no answers; and never without a wallet, from another site, or for too many', async () => {
  const { sent } = base({ 5: 'x' }, false); assert.equal((await call(onb, ANA, 'POST', { x: ['5'] })).status, 503); assert.equal(sent.length, 1); assert.equal((await call(onb, null, 'POST', { x: ['5'] })).status, 401); assert.equal((await call(onb, ANA, 'POST', { x: ['5'] }, 'https://other.example')).status, 403);
  assert.equal((await call(onb, ANA, 'POST', { x: ids(0, 5001) })).status, 400); assert.equal((await call(onb, ANA, 'POST', { x: '5' })).status, 400); assert.deepEqual((await call(onb, ANA, 'POST', { x: ['1),or=(a', null] })).json, { x: {} });
});
test('somebody who came by a posted link says their own name', async () => {
  const row = { name: 'Your FLICK ON link', network: 'link', invitee_key: BEN, claimed_at: 'x' }; let asked = ''; globalThis.fetch = async (u, i = {}) => { if (i.method === 'PATCH') { asked = String(u); Object.assign(row, JSON.parse(i.body)); return Response.json([{ id: 1 }]); } return Response.json([row]); };
  const t = seal(SECRET, { f: ANA, n: '', w: 'link', t: 1 }), mine = async () => (await call(claims, ANA, 'GET')).json.claims.map((c) => [c.name, c.said])[0]; assert.deepEqual(await mine(), ['Your invite link', false]);
  assert.deepEqual((await call(claims, BEN, 'POST', { t, name: '  Ben\u202e \n Okoro ' })).json, { named: 'Ben Okoro' }); assert.ok(asked.includes(`inviter_key=eq.${ANA}&invitee_key=eq.${BEN}&network=eq.link`)); assert.deepEqual(await mine(), ['Ben Okoro', true]);
  for (const name of ['', '07700 900123', 'ben@example.com', 'Your invite link']) assert.equal((await call(claims, BEN, 'POST', { t, name })).status, 400, name); assert.deepEqual(await mine(), ['Ben Okoro', true]);
  assert.equal((await call(claims, BEN, 'POST', { t: seal(SECRET, { f: ANA, n: 'Ben', w: 'x', t: 1 }), name: 'Ben' })).status, 400); assert.equal((await call(claims, ANA, 'POST', { t, name: 'Me' })).json.own, true);
});
