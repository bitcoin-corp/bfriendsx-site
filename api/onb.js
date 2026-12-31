// POST /api/onb { x: ["<X account id>", ...] }  (signed in) -> { x: { "<id>": { handle } } }
// Which of your imported friends are already on b: people who linked that X account to their bWalletX
// (bmintx.com/link/x). Only linked accounts come back; ids that aren't on b are simply absent.
// A list can't prove who somebody follows, so each wallet may ask about 10,000 numbers a day, and each internet address
// 100,000: enough for a shared office or phone network (migrations/006). Neither the numbers nor the address are stored,
// only keyed codes, so the same list again isn't counted twice. The numbers go to the database in the body of a request,
// never in its address, where servers on the way may write them down.
import { createHmac } from 'node:crypto';
import { body, originOk, secret, readSession } from './bwalletx/_auth.js';
import { db } from './_db.js';

const MAX = 5000, CHUNK = 1000, A_DAY = 10000, A_NET = 100000;
/** Where they're asking from, as our host saw it. One home or phone has a whole block of IPv6 addresses, so a block counts as one. */
export const net = (h) => {
  const ip = String(h['x-vercel-forwarded-for'] || h['x-forwarded-for'] || '').split(',')[0].trim().toLowerCase();
  if (!ip.includes(':') || ip.includes('.')) return ip.split(':').pop();
  const [a, b] = ip.split('::'), front = a.split(':').filter(Boolean), back = (b ?? '').split(':').filter(Boolean);
  const all = [...front, ...(b === undefined ? [] : Array(Math.max(0, 8 - front.length - back.length)).fill('0')), ...back];
  return all.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!originOk(req.headers.origin)) return res.status(403).json({ error: 'Wrong origin.' });
  const s = secret(), q = db();
  if (!s || !q) return res.status(503).json({ error: 'Not switched on yet.' });
  const me = (await readSession(req, s))?.sub;
  if (!me) return res.status(401).json({ error: 'Connect bWalletX first.' });
  const asked = (await body(req))?.x;
  if (!Array.isArray(asked) || asked.length > MAX) return res.status(400).json({ error: `Up to ${MAX} at a time.` });
  if (!asked.every((i) => typeof i === 'string' && /^\d{1,25}$/.test(i))) return res.status(400).json({ error: 'Send X account numbers, as text.' });
  const ids = [...new Set(asked)].sort();
  if (!ids.length) return res.status(200).json({ x: {} });
  const day = new Date().toISOString().slice(0, 10);
  const code = (what) => createHmac('sha256', s).update(`bfriendsx check\n${day}\n${what}`).digest('hex');
  const rpc = (name, args) => q('rpc/' + name, { method: 'POST', body: JSON.stringify(args) });
  try {
    const may = await rpc('bfriendsx_check', { p_who: code('wallet ' + me), p_net: code('network ' + net(req.headers)), p_day: day, p_list: code(`list ${me} ${ids.join(',')}`), p_n: ids.length, p_most: A_DAY, p_net_most: A_NET });
    if (!may.ok) return res.status(503).json({ error: 'Not switched on yet.' }); // no counting, no answers
    const said = await may.json();
    if (said === 'network') return res.status(429).json({ limit: 'network', error: 'This network has used up today’s checks.' });
    if (said !== 'ok') return res.status(429).json({ limit: 'wallet', error: `We check up to ${A_DAY.toLocaleString('en-GB')} X accounts a day.` });
    const x = {};
    for (let i = 0; i < ids.length; i += CHUNK) {
      const r = await rpc('bfriendsx_here', { p_ids: ids.slice(i, i + CHUNK) });
      if (!r.ok) return res.status(502).json({ error: 'Lookup failed.' });
      for (const h of await r.json()) x[h.account_id] = { handle: h.handle };
    }
    return res.status(200).json({ x });
  } catch { return res.status(502).json({ error: 'Lookup failed.' }); }
}
