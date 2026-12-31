// Made-up archives only, with made-up numbers. Nothing here asks X for anything.
import test from 'node:test'; import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { signSession } from '@bwalletx/connect/server'; import { friends } from '../lib/flick/index.js'; import { isX, xPeople, xSaid, zipList } from '../lib/flick/x-file.js';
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
test('"there’s nobody" only when both lists are there and truly empty', async () => {
  const of = async (...x) => { const g = await xPeople(x, friends); return [g.people.length, xSaid(g)]; }, none = [f('data/follower.js', list('follower', [])), f('data/following.js', list('following', []))];
  const [n, said] = await of(...none); assert.equal(n, 0); assert.match(said, /There’s nobody/);
  for (const [what, files, want] of [
    ['a field we don’t know', [f('data/follower.js', 'window.YTD.follower.part0 = [{"follower":{"id":"5"}}]'), none[1]], /couldn’t be read/],
    ['another shape', [f('data/follower.js', 'window.YTD.follower.part0 = [{"followers":["5"]}]')], /couldn’t be read/], ['cut short', [f('data/follower.js', list('follower', ['1', '2']).slice(0, -20)), none[1]], /couldn’t be read/], ['no list in it', [f('data/follower.js', ''), none[1]], /couldn’t be read/],
    ['followers only, empty', [none[0]], /who follow you is empty, and the list of people you follow isn’t here/], ['following only, empty', [none[1]], /you follow is empty, and the list of people who follow you isn’t here/], ['no lists', [f('data/tweets.js', '')], /aren’t in it/]]) { const [n, said] = await of(...files); assert.equal(n, 0, what); assert.match(said, want, what); assert.doesNotMatch(said, /nobody/i, what); }
  assert.deepEqual(await of(f('data/follower.js', list('follower', ['1']))), [1, '']); const some = await of(f('data/follower.js', 'window.YTD.follower.part0 = [{"follower":{"accountId":"1"}},{"follower":{"id":"5"}}]')); assert.equal(some[0], 1); assert.match(some[1], /somebody may be missing/);
  assert.ok(!isX(['friends.json', 'Connections.csv', 'result.json', 'contacts.vcf', '__MACOSX/data/._follower.js']));
});
test('too much is said to be too much, not a bad file', async () => {
  let opened = 0; const part = (i) => ({ path: `data/follower-part${i}.js`, size: 10, text: async () => { opened++; return list('follower', [String(i + 1)], i); } });
  const many = await xPeople(Array.from({ length: 50 }, (_, i) => part(i)), friends); assert.equal(opened, 20); assert.equal(many.people.length, 20); assert.match(xSaid(many), /bigger than this page can read, so some people are missing\. Nothing’s wrong/);
  const huge = await xPeople([{ path: 'data/follower.js', size: 2e8, text: async () => assert.fail('opened') }], friends); assert.match(xSaid(huge), /it stops at 100 MB\. Nothing’s wrong/); assert.doesNotMatch(xSaid(huge), /again|nobody/);
  const left = []; const two = await xPeople(['follower', 'following'].map((w, i) => ({ path: `data/${w}.js`, size: 10, text: async (most) => { left.push(most); return i ? list(w, ['2']) : list(w, ['1']) + ' '.repeat(6e7); } })), friends); assert.equal(two.big, false); assert.ok(left[0] === 1e8 && left[1] < 4.1e7, 'one limit for all of them');
});
test('a zip that says it’s small and isn’t is stopped, and one with too many files in it says so', async () => {
  const d = mkdtempSync(join(tmpdir(), 'bfx-')); try {
    mkdirSync(join(d, 'data')); writeFileSync(join(d, 'data/follower.js'), Buffer.alloc(1.2e8, 32)); execFileSync('zip', ['-q', 'a.zip', 'data/follower.js'], { cwd: d }); const b = readFileSync(join(d, 'a.zip')); assert.ok(b.length < 1e6);
    const at = b.indexOf(Buffer.from([0x50, 0x4b, 1, 2])); b.writeUInt32LE(100, at + 24); const inside = await zipList(new Blob([b])); assert.equal(inside[0].size, 100); const g = await xPeople(inside, friends); assert.equal(g.big, true); assert.match(xSaid(g), /stops at 100 MB/);
    const end = b.length - 22; b.writeUInt32LE(2e7, end + 12); b.writeUInt32LE(0, end + 16); assert.equal(await zipList(new Blob([Buffer.alloc(3e7), b])), 'big');
  } finally { rmSync(d, { recursive: true, force: true }); }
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
const { default: onb, net } = await import('../api/onb.js'), claims = (await import('../api/claims.js')).default, { seal } = await import('../api/invite.js'); const ANA = '02' + 'a'.repeat(64), BEN = '03' + 'b'.repeat(64);
const call = async (h, me, method, body, origin = 'https://bfriendsx.com', more = {}) => { const o = { status: 200 }, res = { setHeader() {}, status(c) { o.status = c; return res; }, json(j) { o.json = j; return res; }, end() { return res; } };
  await h({ method, url: '/', query: {}, body, headers: { ...more, origin, cookie: me ? `__Host-bwx_session=${await signSession({ sub: me }, { secret: SECRET })}` : '' } }, res); return o; };
/** Counts as migrations/006 does. */
const base = (linked, on = true) => { const rows = new Map(), sent = [], used = (who) => [...rows].reduce((n, [k, v]) => n + (k.startsWith(who) ? v : 0), 0); globalThis.fetch = async (u, i = {}) => { u = String(u); sent.push([u, i.body ?? '']); assert.equal(i.method, 'POST'); const p = JSON.parse(i.body); if (!on) return Response.json({}, { status: 404 });
  if (u.endsWith('/rpc/bfriendsx_check')) { if (rows.has(p.p_who + p.p_list)) return Response.json('ok'); if (used(p.p_who) + p.p_n > p.p_most) return Response.json('wallet'); if (used(p.p_net) + p.p_n > p.p_net_most) return Response.json('network'); rows.set(p.p_who + p.p_list, p.p_n); rows.set(p.p_net + p.p_list, p.p_n); return Response.json('ok'); }
  assert.ok(u.endsWith('/rpc/bfriendsx_here')); assert.ok(p.p_ids.length <= 1000); return Response.json(p.p_ids.filter((x) => linked[x]).map((x) => ({ account_id: x, handle: linked[x], identity_key: 'never' }))); }; return { rows, sent }; };
const ids = (a, n) => Array.from({ length: n }, (_, i) => num(a + i)); const from = (ip) => ({ 'x-forwarded-for': ip });
test('who’s here: the number and the handle, and no wallet key; no number is ever in an address', async () => { const { sent } = base({ [num(3)]: 'ana_example', [num(4100)]: 'ben_example' }); const r = await call(onb, ANA, 'POST', { x: ids(0, 5000) }); assert.deepEqual(r.json, { x: { [num(3)]: { handle: 'ana_example' }, [num(4100)]: { handle: 'ben_example' } } }); assert.equal(sent.length, 6); for (const [u] of sent) assert.doesNotMatch(u, /\d{5}|\?/); });
test('10,000 different numbers a day; the same list again, in any order, is free; another wallet has its own', async () => {
  const { sent } = base({}); for (const k of [0, 5000]) assert.equal((await call(onb, ANA, 'POST', { x: ids(k, 5000) }, undefined, from('192.0.2.7'))).status, 200);
  assert.equal((await call(onb, ANA, 'POST', { x: ids(0, 5000).reverse() })).status, 200); const no = await call(onb, ANA, 'POST', { x: ['77'] }); assert.equal(no.status, 429); assert.deepEqual([no.json.x, no.json.limit], [undefined, 'wallet']); assert.equal((await call(onb, BEN, 'POST', { x: ['77'] })).status, 200);
  for (const [, b] of sent.filter(([u]) => u.endsWith('_check'))) assert.ok(!b.includes(ANA) && !/90000000|192\.0\.2/.test(b), 'no wallet, number or address is given to be kept');
});
test('an address has a limit too, however many wallets ask from it', async () => {
  base({}); const wallet = (i) => '02' + i.toString(16).padStart(64, '0'); for (let i = 0; i < 20; i++) assert.equal((await call(onb, wallet(i), 'POST', { x: ids(i * 5000, 5000) }, undefined, from('192.0.2.7, 10.0.0.1'))).status, 200);
  const no = await call(onb, wallet(99), 'POST', { x: ['77'] }, undefined, from('192.0.2.7')); assert.equal(no.status, 429); assert.equal(no.json.limit, 'network'); assert.equal((await call(onb, wallet(99), 'POST', { x: ['77'] }, undefined, from('192.0.2.8'))).status, 200);
  const at = (ip) => net(from(ip)); assert.equal(at('2001:db8:1:2:aaaa::1'), '2001:db8:1:2'); assert.equal(at('2001:0db8:0001:0002::9'), '2001:db8:1:2'); assert.equal(at('2001:db8::1'), '2001:db8:0:0'); assert.equal(at('::ffff:192.0.2.7'), '192.0.2.7'); assert.equal(at('192.0.2.7'), '192.0.2.7'); assert.equal(net({ 'x-vercel-forwarded-for': '192.0.2.9', ...from('1.1.1.1') }), '192.0.2.9');
});
test('no counting, no answers; and never without a wallet, from another site, for too many, or for anything but numbers', async () => {
  const { sent } = base({ 5: 'x' }, false); assert.equal((await call(onb, ANA, 'POST', { x: ['5'] })).status, 503); assert.equal(sent.length, 1); assert.equal((await call(onb, null, 'POST', { x: ['5'] })).status, 401); assert.equal((await call(onb, ANA, 'POST', { x: ['5'] }, 'https://other.example')).status, 403);
  for (const body of [{ x: ids(0, 5001) }, { x: '5' }, {}, 'null', { x: [{ toString: 1 }] }, { x: [null] }, { x: [5] }, { x: ['1),or=(a'] }, { x: [['5']] }]) assert.equal((await call(onb, ANA, 'POST', body)).status, 400, JSON.stringify(body).slice(0, 40)); assert.equal(sent.length, 1); assert.deepEqual((await call(onb, ANA, 'POST', { x: [] })).json, { x: {} });
});
test('somebody who came by a posted link says their own name', async () => {
  const row = { name: 'Your FLICK ON link', network: 'link', invitee_key: BEN, claimed_at: 'x' }; let asked = ''; globalThis.fetch = async (u, i = {}) => { if (i.method === 'PATCH') { asked = String(u); Object.assign(row, JSON.parse(i.body)); return Response.json([{ id: 1 }]); } return Response.json([row]); };
  const t = seal(SECRET, { f: ANA, n: '', w: 'link', t: 1 }), mine = async () => (await call(claims, ANA, 'GET')).json.claims.map((c) => [c.name, c.said])[0]; assert.deepEqual(await mine(), ['Your invite link', false]);
  assert.deepEqual((await call(claims, BEN, 'POST', { t, name: '  Ben\u202e \n Okoro ' })).json, { named: 'Ben Okoro' }); assert.ok(asked.includes(`inviter_key=eq.${ANA}&invitee_key=eq.${BEN}&network=eq.link`)); assert.deepEqual(await mine(), ['Ben Okoro', true]);
  for (const name of ['', { toString: 1 }, '07700 900123', 'ben@example.com', 'Your invite link']) assert.equal((await call(claims, BEN, 'POST', { t, name })).status, 400, JSON.stringify(name)); assert.deepEqual(await mine(), ['Ben Okoro', true]);
  assert.equal((await call(claims, BEN, 'POST', { t: seal(SECRET, { f: ANA, n: 'Ben', w: 'x', t: 1 }), name: 'Ben' })).status, 400); assert.equal((await call(claims, ANA, 'POST', { t, name: 'Me' })).json.own, true);
});
