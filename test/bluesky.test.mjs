// Made-up answers only: nothing here asks the real Bluesky.
import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { bluesky, handle } from '../lib/flick/bluesky.js'; import { privateName } from '../lib/flick/private-name.js';
const asked = []; const answer = (f) => { asked.length = 0; globalThis.fetch = async (u, o) => { const url = new URL(u); asked.push([url, o]); return f(url.searchParams, o, asked.length); }; };
const who = (n, x = {}) => ({ did: 'did:plc:' + n, handle: n + '.example.com', displayName: n, ...x });
test('names: what counts as one', () => { assert.deepEqual(['@Ana', 'ana.bsky.social', 'https://bsky.app/profile/ana.com/post/1', '\u202aana\u202c', 'ana holt', '', '<b>', 'a..b', '-a.com', 'ana@example.com', 'did:plc:abc', 'a.com&actor=b.com', 'x'.repeat(64) + '.com'].map(handle), ['ana.bsky.social', 'ana.bsky.social', 'ana.com', 'ana.bsky.social', '', '', '', '', '', '', '', '', '']); });
test('asks one address, for follows only, with nothing about this person', async () => {
  answer(() => Response.json({ follows: [who('ana')] })); await bluesky('me.example.com');
  const [u, o] = asked[0]; assert.equal(u.origin + u.pathname, 'https://public.api.bsky.app/xrpc/app.bsky.graph.getFollows'); assert.equal(u.search, '?actor=me.example.com&limit=100'); assert.equal(asked.length, 1);
  assert.deepEqual([o.credentials, o.referrerPolicy, o.redirect, o.method, o.headers], ['omit', 'no-referrer', 'error', undefined, undefined]);
  assert.deepEqual(readFileSync(new URL('../lib/flick/bluesky.js', import.meta.url), 'utf8').match(/https:\/\/(?!bsky\.app\/profile)[\w./]+/g), ['https://public.api.bsky.app/xrpc/app.bsky.graph.getFollows']);
});
test('people who asked not to be shown to signed-out visitors are left out, and counted', async () => {
  answer(() => Response.json({ follows: [who('ana'), who('ben', { labels: [{ val: 'other' }, { val: '!no-unauthenticated' }] }), who('cleo', { labels: [{ val: '!no-unauthenticated', neg: true }] })] }));
  const r = await bluesky('me.com'); assert.deepEqual([r.people.map((p) => p.name), r.hidden], [['ana', 'cleo'], 1]); assert.ok(!JSON.stringify(r.people).includes('ben'));
});
test('strangers’ text is only text', async () => {
  answer(() => Response.json({ follows: [who('a', { displayName: '\u202egnp\n<img src=x>\u2066 \u0000 ok', avatar: 'https://cdn.example/x' }), who('b', { displayName: 'x'.repeat(5000) }), who('c', { displayName: { a: 1 } }), who('d', { handle: 'x"><script>' }), who('e', { handle: 'handle.invalid' }), null, 'x', who('f', { did: 5 }), who('g', { displayName: '👩‍🚀 Mia' }), who('a')] }));
  const { people } = await bluesky('me.com'); assert.deepEqual(people.map((p) => p.name.length > 100 ? 'long' : p.name), ['a', 'x'.repeat(80), 'c.example.com', '👩‍🚀 Mia']); assert.ok(!/cdn\.example|avatar|face/.test(JSON.stringify(people)));
});
test('a number or email used as a Bluesky name isn’t sent', async () => {
  answer(() => Response.json({ follows: [who('a', { displayName: '07700 900123' }), who('b', { displayName: 'ana@example.com' }), who('c', { displayName: '', handle: 'jo07700900123.bsky.social' }), who('d', { displayName: 'Ana Holt' })] }));
  assert.deepEqual((await bluesky('me.com')).people.map((p) => privateName(p.name, 'bluesky')), ['A Bluesky contact', 'A Bluesky contact', 'A Bluesky contact', 'Ana Holt']);
});
test('stops at 5,000, at the end, when told to, and when pages repeat', async () => {
  let n = 0; const page = (cursor) => Response.json({ cursor, follows: Array.from({ length: 100 }, () => who('p' + n++)) });
  answer((q, o, k) => page('c' + k)); let r = await bluesky('me.com'); assert.deepEqual([r.people.length, r.end, asked.length], [5000, 'cap', 50]); assert.equal(asked[1][0].searchParams.get('cursor'), 'c1');
  answer((q, o, k) => page(k < 3 ? 'c' + k : undefined)); r = await bluesky('me.com'); assert.deepEqual([r.people.length, r.end], [300, 'all']);
  answer(() => page('same')); r = await bluesky('me.com'); assert.deepEqual([asked.length, r.end], [2, 'all']);
  const c = new AbortController(); answer((q, o, k) => { if (k === 3) return new Promise((_, no) => { o.signal.addEventListener('abort', () => no(new Error('aborted'))); c.abort(); }); return page('c' + k); }); r = await bluesky('me.com', { stop: c.signal }); assert.deepEqual([r.people.length, r.end, asked.length], [200, 'stopped', 3]);
});
test('no such name, too many asks, and offline', async () => {
  const fails = async (f, m) => { answer(f); await assert.rejects(bluesky('me.com'), { message: m }); };
  await fails(() => Response.json({ error: 'InvalidRequest', message: 'Actor not found' }, { status: 400 }), 'none'); await fails(() => new Response('', { status: 429 }), 'busy'); await fails(() => new Response('', { status: 500 }), 'down'); await fails(() => { throw new TypeError('Failed to fetch'); }, 'down'); await fails(() => Response.json({ nope: 1 }), 'down'); await fails(() => new Response('<html>'), 'down');
  answer((q, o, k) => k === 1 ? Response.json({ cursor: 'c', follows: [who('ana')] }) : new Response('', { status: 429 })); const r = await bluesky('me.com'); assert.deepEqual([r.people.length, r.end], [1, 'busy']);
});
