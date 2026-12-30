// Bluesky: who somebody follows there is public, so a name is enough. The browser asks Bluesky directly, only when the button is pressed.
// Everything that comes back was written by strangers: it's only ever shown as text, and no picture is loaded.
const API = 'https://public.api.bsky.app/xrpc/app.bsky.graph.getFollows';
const PAGES = 50; // 100 people a page
const NAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** "@ana", "ana", "ana.bsky.social", "ana.com" or a profile link -> a Bluesky name, or '' */
export const handle = (v) => {
  const h = String(v).trim().replace(/\p{Cf}/gu, '').replace(/^https?:\/\/(www\.)?bsky\.app\/profile\//i, '').split(/[/?#]/)[0].replace(/^@/, '').toLowerCase();
  const full = h.includes('.') ? h : h && `${h}.bsky.social`;
  return NAME.test(full) ? full : '';
};
// Control, hidden and direction-changing characters out, one line, a sensible length. The joiner inside emoji stays.
const tidy = (v) => typeof v === 'string' ? [...v.replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').replace(/(?!\u200d)\p{Cf}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 80).join('').trim() : '';
const ask = async (q, stop) => {
  const c = new AbortController(), end = () => c.abort(), t = setTimeout(end, 20000); stop?.addEventListener('abort', end);
  try {
    const r = await fetch(`${API}?${q}`, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    if (!r.ok) throw new Error(r.status === 400 ? 'none' : r.status === 429 ? 'busy' : 'down');
    const j = await r.json(); if (!Array.isArray(j?.follows)) throw new Error('down');
    return j;
  } catch (e) { throw new Error(['none', 'busy'].includes(e.message) ? e.message : 'down'); } finally { clearTimeout(t); stop?.removeEventListener('abort', end); }
};
/**
 * Who `actor` follows. `end` says how it finished: 'all', 'cap' (the first 5,000), 'stopped', or 'busy' / 'down' part way, with the people found so far.
 * Throws 'none', 'busy' or 'down' when nothing could be read.
 */
export async function bluesky(actor, { step = () => {}, stop } = {}) {
  const people = new Map(); let cursor = '', hidden = 0, end = 'cap';
  for (let p = 0; p < PAGES; p++) {
    if (stop?.aborted) { end = 'stopped'; break; }
    let j; try { j = await ask(new URLSearchParams({ actor, limit: 100, ...(cursor && { cursor }) }), stop); }
    catch (e) { if (stop?.aborted) { end = 'stopped'; break; } if (!p) throw e; end = e.message === 'busy' ? 'busy' : 'down'; break; }
    for (const f of j.follows.slice(0, 100)) {
      // People can ask not to be shown to anyone signed out of Bluesky. We are, so we leave them out.
      if (Array.isArray(f?.labels) && f.labels.some((l) => l?.val === '!no-unauthenticated' && !l.neg)) { hidden++; continue; }
      const name = typeof f?.handle === 'string' ? f.handle.toLowerCase() : '';
      if (typeof f?.did !== 'string' || !NAME.test(name) || name === 'handle.invalid') continue;
      people.set(f.did, { network: 'bluesky', key: f.did, name: tidy(f.displayName) || name, handle: name, url: `https://bsky.app/profile/${name}`, email: null, company: null, phone: null, relation: 'following', since: null });
    }
    step(people.size);
    if (typeof j.cursor !== 'string' || !j.cursor || j.cursor === cursor) { end = 'all'; break; }
    cursor = j.cursor;
  }
  return { people: [...people.values()], hidden, end };
}
