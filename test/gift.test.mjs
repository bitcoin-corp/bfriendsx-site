// Real gift.js and the real SDK it ships with, against a pretend WhatsOnChain and a pretend wallet. Nothing leaves this machine.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const sdkUrl = new URL('../vendor/bsv-sdk-2.8.10.min.js', import.meta.url).href;
const { PrivateKey, PublicKey, P2PKH, Transaction } = await import(sdkUrl);
const file = join(mkdtempSync(join(tmpdir(), 'gift-')), 'gift.mjs');
const source = process.env.GIFT_JS ? readFileSync(process.env.GIFT_JS, 'utf8') : readFileSync(new URL('../gift.js', import.meta.url), 'utf8');
writeFileSync(file, source.replace("'/vendor/bsv-sdk-2.8.10.min.js'", JSON.stringify(sdkUrl)));
const realTimeout = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, Math.min(ms, 1), ...a);
globalThis.window = globalThis;
const G = await import(file);

const ben = PrivateKey.fromRandom(), eve = PrivateKey.fromRandom(), ana = PrivateKey.fromRandom();
const idOf = (k) => k.toPublicKey().toString();
/** A chain holding one gift, with a hook to answer a request differently. */
function chain(expiry = null) {
  const key = PrivateKey.fromRandom(), lock = new P2PKH().lock(key.toAddress());
  const root = new Transaction(1, [], [{ lockingScript: new P2PKH().lock(PrivateKey.fromRandom().toAddress()), satoshis: 90000 }], 0);
  const fund = new Transaction(1, [{ sourceTransaction: root, sourceOutputIndex: 0, unlockingScript: new P2PKH().lock(key.toAddress()) }], [{ lockingScript: lock, satoshis: 50000 }], 0);
  const c = { key, g: { key, txid: fund.id('hex'), expiry }, txs: new Map([[root.id('hex'), root.toHex()], [fund.id('hex'), fund.toHex()]]), spent: new Map(), posts: 0, hook: null };
  c.accept = (hex) => { const tx = Transaction.fromHex(hex), id = tx.id('hex'); if (c.txs.has(id)) return true;
    if (tx.inputs.some((i) => c.spent.has(`${i.sourceTXID}:${i.sourceOutputIndex}`))) return false;
    for (const i of tx.inputs) c.spent.set(`${i.sourceTXID}:${i.sourceOutputIndex}`, id); c.txs.set(id, hex); return true; };
  globalThis.fetch = async (u, i = {}) => {
    u = String(u); assert.ok(u.startsWith('https://api.whatsonchain.com/v1/bsv/main/'));
    const p = u.split('/main')[1], post = i.method === 'POST';
    if (post) c.posts++;
    const h = c.hook && c.hook(p, post ? JSON.parse(i.body).txhex : null); if (h === 'lost') throw new TypeError('Failed to fetch'); if (h) return h;
    if (post) return c.accept(JSON.parse(i.body).txhex) ? new Response('ok') : new Response('txn-mempool-conflict', { status: 400 });
    const m = /^\/tx\/(?:hash\/)?([0-9a-f]{64})(?:\/(\w+))?(\/spent)?$/.exec(p); assert.ok(m, p);
    if (m[3]) { const by = c.spent.get(`${m[1]}:${m[2]}`); return by ? Response.json({ txid: by }) : new Response('', { status: 404 }); }
    if (!c.txs.has(m[1])) return new Response('', { status: 404 });
    if (m[2] === 'beef') {   // the root counts as confirmed: a proof with only itself in the block
      if (m[1] !== root.id('hex')) return new Response('', { status: 404 });
      return new Response('', { status: 404 });
    }
    return new Response(m[2] === 'hex' ? c.txs.get(m[1]) : '{}');
  };
  return c;
}
/** A wallet that really checks it can find the money: the output must pay the key its derivation gives. */
function walletOf(k) {
  const w = { got: [], broken: false, async internalizeAction({ tx, outputs }) {
    if (w.broken) throw new Error('wallet closed');
    const t = Transaction.fromAtomicBEEF(tx), { outputIndex: n, paymentRemittance: r } = outputs[0];
    const child = k.deriveChild(PublicKey.fromString(r.senderIdentityKey), `2-3241645161d8-${r.derivationPrefix} ${r.derivationSuffix}`);
    assert.equal(t.outputs[n].lockingScript.toHex(), new P2PKH().lock(child.toAddress()).toHex(), 'the wallet can spend it');
    w.got.push(t.id('hex')); return { accepted: true };
  } };
  window.bfxWallet = w; return w;
}

test('a plain claim lands in the wallet', async () => {
  const c = chain(), w = walletOf(ben), r = await G.claimGift(c.g, idOf(ben));
  assert.equal(w.got.length, 1); assert.ok(r.sats > 49900 && r.sats < 50000);
});
test('⚠ the network took it but the answer was lost: still claimed, sent once', async () => {
  const c = chain(), w = walletOf(ben);
  c.hook = (p, hex) => { if (hex) { c.accept(hex); return 'lost'; } };
  await G.claimGift(c.g, idOf(ben)); assert.equal(w.got.length, 1); assert.equal(c.posts, 1);
});
test('⚠ the network has it but refuses the second copy: not called claimed by somebody else', async () => {
  const c = chain(), w = walletOf(ben);
  c.hook = (p, hex) => { if (hex) { c.accept(hex); return new Response('txn-already-known', { status: 400 }); } };
  await G.claimGift(c.g, idOf(ben)); assert.equal(w.got.length, 1);
});
test('⚠ too busy twice (a blocked answer), then fine', async () => {
  const c = chain(), w = walletOf(ben); let n = 0;
  c.hook = (p, hex) => (hex && n++ < 2 ? 'lost' : null);
  await G.claimGift(c.g, idOf(ben)); assert.equal(w.got.length, 1); assert.equal(c.posts, 3);
});
test('⚠ the tab closed after sending: the same link and wallet get it back, nobody else does', async () => {
  const c = chain(), w = walletOf(ben); w.broken = true;
  await assert.rejects(G.claimGift(c.g, idOf(ben)), /hasn’t added it yet/);
  const e = walletOf(eve); await assert.rejects(G.claimGift(c.g, idOf(eve)), /already been claimed/); assert.equal(e.got.length, 0);
  const again = walletOf(ben), r = await G.claimGift(c.g, idOf(ben), { onlyMine: true });
  assert.equal(again.got.length, 1); assert.ok(r.sats > 49900); assert.equal(c.posts, 1);
});
test('⚠ onlyMine never claims a gift that is still there', async () => {
  const c = chain(); walletOf(ben);
  await assert.rejects(G.claimGift(c.g, idOf(ben), { onlyMine: true }), /hasn’t been claimed/); assert.equal(c.posts, 0);
});
test('⚠ when the chain can’t be read, nothing is called claimed or unclaimed, and nothing is sent', async () => {
  const c = chain(); walletOf(ben); c.hook = (p) => (p.endsWith('/spent') ? 'lost' : null);
  await assert.rejects(G.potOf(c.g), /Could not reach/); await assert.rejects(G.claimGift(c.g, idOf(ben)), /Could not reach/); assert.equal(c.posts, 0);
});
test('the network never answers: says nothing is lost, and a later try works', async () => {
  const c = chain(), w = walletOf(ben); c.hook = (p, hex) => (hex || p.includes('/hash/') ? 'lost' : null);
  await assert.rejects(G.claimGift(c.g, idOf(ben)), /Nothing is lost/); c.hook = null;
  await G.claimGift(c.g, idOf(ben)); assert.equal(w.got.length, 1);
});
test('the network says no: said plainly, and the gift is still there', async () => {
  const c = chain(); walletOf(ben); c.hook = (p, hex) => (hex ? new Response('fee too low', { status: 400 }) : null);
  await assert.rejects(G.claimGift(c.g, idOf(ben)), /did not accept/); c.hook = null; assert.equal((await G.potOf(c.g)).sats, 50000);
});
test('⚠ making a gift, then taking it back after expiry when the wallet missed it the first time', async () => {
  const c = chain(); let refund;
  const w = walletOf(ana);
  w.createAction = async ({ outputs }) => { const src = new Transaction(1, [], [{ lockingScript: new P2PKH().lock(ana.toAddress()), satoshis: 90000 }], 1);
    const t = new Transaction(1, [{ sourceTransaction: src, sourceOutputIndex: 0, unlockingScript: new P2PKH().lock(ana.toAddress()) }], [{ lockingScript: { toHex: () => outputs[0].lockingScript }, satoshis: outputs[0].satoshis }], 0);
    t.outputs[0].lockingScript = new P2PKH().lock(ana.toAddress()).constructor.fromHex(outputs[0].lockingScript);
    c.txs.set(src.id('hex'), src.toHex()); c.txs.set(t.id('hex'), t.toHex()); return { txid: t.id('hex') }; };
  c.hook = (p) => (p === '/exchangerate' ? Response.json({ rate: 20 }) : null);
  const m = await G.makeGift(50000, { senderKey: idOf(ana), days: 1 }); refund = m.refund; assert.ok(refund && m.expiry);
  const now = Date.now; Date.now = () => (m.expiry + 60) * 1000;
  try {
    await assert.rejects(G.reclaim({ ...refund, refundTxid: 'ab'.repeat(32) }, idOf(ana)), /damaged/); assert.equal(c.posts, 0);
    w.broken = true; await assert.rejects(G.reclaim(refund, idOf(ana)), /hasn’t added it yet/);
    assert.equal(await G.refundStatus(refund), 'refunded');
    w.broken = false; await G.reclaim(refund, idOf(ana)); assert.equal(w.got.length, 1);
  } finally { Date.now = now; }
});
