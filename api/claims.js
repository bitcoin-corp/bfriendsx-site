// POST /api/claims { t }  (signed in as the invited friend) -> { claimed: true }   records that the invite was accepted
// POST /api/claims { t, name }  the same, for somebody who came by a link posted anywhere: what the sender should call them
// GET  /api/claims        (signed in)                       -> { from, claims: [{ name, network, invitee, claimedAt, said }] }
//   said: they typed that name themselves, so it's what they say and not proof of who they are
import { body, originOk, secret, readSession } from './bwalletx/_auth.js';
import { open } from './invite.js';
import { db } from './_db.js';
import { holdsContact } from '../lib/flick/private-name.js';

// A link posted anywhere isn't made for anybody by name. Until they say theirs, the row holds one of these.
const LINK_NAME = 'Your invite link', NOBODY = new Set([LINK_NAME, 'Your FLICK ON link']);
const clean = (v) => String(v ?? '').slice(0, 1000).replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40).replace(/[\ud800-\udbff]$/, '').trim();

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const s = secret(), q = db();
  if (!s || !q) return res.status(503).json({ error: 'Claims are not switched on yet.' });
  const me = (await readSession(req, s))?.sub;
  if (!me) return res.status(401).json({ error: 'Connect bWalletX first.' });

  if (req.method === 'GET') {
    const r = await q(`bfriendsx_claims?inviter_key=eq.${me}&select=name,network,invitee_key,claimed_at&order=claimed_at.desc&limit=5000`);
    if (!r.ok) return res.status(502).json({ error: 'Could not load your friends.' });
    return res.status(200).json({ from: me, claims: (await r.json()).map((c) => { const said = c.network === 'link' && !NOBODY.has(c.name); return { name: c.network === 'link' && !said ? LINK_NAME : c.name, network: c.network, invitee: c.invitee_key, claimedAt: c.claimed_at, said }; }) });
  }
  if (req.method !== 'POST') return res.status(405).end();
  if (!originOk(req.headers.origin)) return res.status(403).json({ error: 'Wrong origin.' });
  const b = (await body(req)) ?? {}, d = open(s, b.t);
  if (!d) return res.status(404).json({ error: 'That invite link is broken.' });
  if (d.f === me) return res.status(200).json({ claimed: false, own: true });
  if (b.name !== undefined) {
    if (d.w !== 'link') return res.status(400).json({ error: 'This invite already has a name.' });
    const name = typeof b.name === 'string' ? clean(b.name) : '';
    if (!name || NOBODY.has(name)) return res.status(400).json({ error: 'Type the name your friend knows you by.' });
    if (holdsContact(name)) return res.status(400).json({ error: 'That looks like a number or an email. Use just your name.' });
    const u = await q(`bfriendsx_claims?inviter_key=eq.${d.f}&invitee_key=eq.${me}&network=eq.link&select=id`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ name }) });
    if (!u.ok || !(await u.json()).length) return res.status(502).json({ error: 'Could not save your name. Try again.' });
    return res.status(200).json({ named: name });
  }
  const r = await q('bfriendsx_claims?on_conflict=inviter_key,invitee_key,network', {
    method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({ inviter_key: d.f, invitee_key: me, network: d.w, name: d.n || LINK_NAME, invited_at: new Date(d.t).toISOString() }),
  });
  if (!r.ok) {
    // 23514: the table's own list of networks doesn't have this one yet (migrations/005)
    if ((await r.json().catch(() => null))?.code === '23514') return res.status(503).json({ notYet: true, error: 'This kind of invite can’t be recorded yet, so your friend won’t see that you joined. Open the link again later.' });
    return res.status(502).json({ error: 'Could not record that. Try again.' });
  }
  return res.status(200).json({ claimed: true });
}
