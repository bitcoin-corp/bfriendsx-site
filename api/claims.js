// POST /api/claims { t }  (signed in as the invited friend) -> { claimed: true }   records that the invite was accepted
// GET  /api/claims        (signed in)                       -> { from, claims: [{ name, network, invitee, claimedAt }] }
import { body, originOk, secret, readSession } from './bwalletx/_auth.js';
import { open } from './invite.js';
import { db } from './_db.js';

// Older rows hold an earlier name for this link, so the name shown is always this one.
const LINK_NAME = 'Your invite link';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const s = secret(), q = db();
  if (!s || !q) return res.status(503).json({ error: 'Claims are not switched on yet.' });
  const me = (await readSession(req, s))?.sub;
  if (!me) return res.status(401).json({ error: 'Connect bWalletX first.' });

  if (req.method === 'GET') {
    const r = await q(`bfriendsx_claims?inviter_key=eq.${me}&select=name,network,invitee_key,claimed_at&order=claimed_at.desc&limit=5000`);
    if (!r.ok) return res.status(502).json({ error: 'Could not load your friends.' });
    return res.status(200).json({ from: me, claims: (await r.json()).map((c) => ({ name: c.network === 'link' ? LINK_NAME : c.name, network: c.network, invitee: c.invitee_key, claimedAt: c.claimed_at })) });
  }
  if (req.method !== 'POST') return res.status(405).end();
  if (!originOk(req.headers.origin)) return res.status(403).json({ error: 'Wrong origin.' });
  const d = open(s, (await body(req)).t);
  if (!d) return res.status(404).json({ error: 'That invite link is broken.' });
  if (d.f === me) return res.status(200).json({ claimed: false, own: true });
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
