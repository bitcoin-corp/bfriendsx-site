// Invite links for friends imported from another network, and your one invite link for everyone else.
//   POST /api/invite { friends: [{ name, network }] }  (signed in)  -> { from, links: [{ name, network, url }] }
//   POST /api/invite { general: true, from: "Richard" } (signed in) -> { url }   one link to post anywhere
//   GET  /api/invite?t=<token>                                      -> { from, name, network, at }
// No database: each link carries its invite sealed (AES-256-GCM) so it can't be read or forged. Only a name,
// a network and the time go in. Emails and numbers aren't asked for, and a name that looks like one is replaced.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { privateName } from '../lib/flick/private-name.js';
import { ORIGIN, body, originOk, secret, readSession } from './bwalletx/_auth.js';

const NETWORKS = new Set(['x', 'facebook', 'instagram', 'linkedin', 'tiktok', 'youtube', 'telegram', 'phone', 'bluesky']);
const MAX = 500;
// The address in the links people send. bfriendsx.com sends these on to this site, keeping what is after the #.
const LINKS = process.env.INVITE_ORIGIN || 'https://bfriendsx.com';
const key = (s) => createHash('sha256').update('bfriendsx invite\n' + s).digest();
export const seal = (s, d) => {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(s), iv);
  const b = Buffer.concat([c.update(JSON.stringify(d), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64url');
};
export const open = (s, t) => {
  try {
    const b = Buffer.from(String(t), 'base64url');
    const d = createDecipheriv('aes-256-gcm', key(s), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch { return null; }
};
const clean = (v, most = 80) => String(v ?? '').slice(0, 1000).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, most);

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const s = secret();
  if (!s) return res.status(503).json({ error: 'bWalletX connect is not switched on yet.' });

  if (req.method === 'GET') {
    const d = open(s, req.query?.t ?? new URL(req.url, ORIGIN).searchParams.get('t'));
    if (!d) return res.status(404).json({ error: 'That invite link is broken or was cut short.' });
    return res.status(200).json({ from: d.f, fromName: d.s || null, name: d.n, network: d.w, at: d.t });
  }
  if (req.method !== 'POST') return res.status(405).end();
  if (!originOk(req.headers.origin)) return res.status(403).json({ error: 'Wrong origin.' });
  const me = await readSession(req, s);
  if (!me?.sub) return res.status(401).json({ error: 'Connect bWalletX first, so your friends know the invite is from you.' });
  const b = await body(req);
  if (b.general) {
    const from = clean(b.from).slice(0, 40);
    return res.status(200).json({ url: `${LINKS}/i/${seal(s, { f: me.sub, n: '', w: 'link', t: Date.now(), ...(from ? { s: from } : {}) })}` });
  }
  const list = b.friends;
  if (!Array.isArray(list) || !list.length) return res.status(400).json({ error: 'No friends picked.' });
  if (list.length > MAX) return res.status(400).json({ error: `Up to ${MAX} invites at a time.` });
  const t = Date.now();
  const links = list.flatMap((f) => {
    const network = clean(f?.network).toLowerCase(), name = privateName(clean(f?.name, 200), network).slice(0, 80).trim(); // checked before it's cut to fit; the page cuts it the same way
    if (!name || !NETWORKS.has(network)) return [];
    return [{ name, network, url: `${LINKS}/i/${seal(s, { f: me.sub, n: name, w: network, t })}` }];
  });
  return res.status(200).json({ from: me.sub, links }); // whose they are: the page may have changed wallet meanwhile
}
