// POST /api/onb { x: ["<X account id>", ...] }  (signed in) -> { x: { "<id>": { handle } } }
// Which of your imported friends are already on b: people who linked that X account to their bWalletX
// (bmintx.com/link/x). Only linked accounts come back; ids that aren't on b are simply absent.
// A list can't prove who somebody follows, so each wallet may ask about 10,000 numbers a day (migrations/006).
// The numbers are never stored: only a code for the list, so the same list again isn't counted twice.
import { createHmac } from 'node:crypto';
import { body, originOk, secret, readSession } from './bwalletx/_auth.js';
import { db } from './_db.js';

const MAX = 5000, CHUNK = 200, A_DAY = 10000;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!originOk(req.headers.origin)) return res.status(403).json({ error: 'Wrong origin.' });
  const s = secret(), q = db();
  if (!s || !q) return res.status(503).json({ error: 'Not switched on yet.' });
  const me = (await readSession(req, s))?.sub;
  if (!me) return res.status(401).json({ error: 'Connect bWalletX first.' });
  const asked = (await body(req)).x;
  if (!Array.isArray(asked) || asked.length > MAX) return res.status(400).json({ error: `Up to ${MAX} at a time.` });
  const ids = [...new Set(asked.map(String).filter((i) => /^\d{1,25}$/.test(i)))].sort();
  if (!ids.length) return res.status(200).json({ x: {} });
  const day = new Date().toISOString().slice(0, 10);
  const code = (what) => createHmac('sha256', s).update(`bfriendsx check\n${day}\n${me}\n${what}`).digest('hex');
  try {
    const may = await q('rpc/bfriendsx_check', { method: 'POST', body: JSON.stringify({ p_who: code('who'), p_day: day, p_list: code('list ' + ids.join(',')), p_n: ids.length, p_most: A_DAY }) });
    if (!may.ok) return res.status(503).json({ error: 'Not switched on yet.' }); // no counting, no answers
    if ((await may.json()) !== true) return res.status(429).json({ limit: A_DAY, error: `We check up to ${A_DAY.toLocaleString('en-GB')} X accounts a day.` });
    const x = {};
    for (let i = 0; i < ids.length; i += CHUNK) {
      const r = await q(`bx_handles?network=eq.x&account_id=in.(${ids.slice(i, i + CHUNK).join(',')})&select=account_id,handle`);
      if (!r.ok) return res.status(502).json({ error: 'Lookup failed.' });
      for (const h of await r.json()) x[h.account_id] = { handle: h.handle };
    }
    return res.status(200).json({ x });
  } catch { return res.status(502).json({ error: 'Lookup failed.' }); }
}
