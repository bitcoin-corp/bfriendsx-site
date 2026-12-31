// "Your X friends" on /friends: one link to post, then the file X sends. friends.js reads the file and draws the list.
// Nothing here asks X for anything: its pages open in a tab of their own, and only when they're pressed.
const $ = (id) => document.getElementById(id);
const keep = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* this browser keeps nothing: the page still works */ } };
const kept = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const ASKED = 'bfx-x-asked'; // the day they said they'd asked X. Kept on this device, and nowhere else
/** X's own page for writing a post, with the words filled in. They press Post there themselves. */
export const postLink = (text, url) => `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;
export const WORDS = 'I’m bringing my friends to bFriendsX. Here’s my invite, it’s free to join:';

export function xCard({ say, copy }) {
  let me = null, turn = 0;
  // ── 1. one link ──
  $('xName').value = kept('invite-from').slice(0, 40);
  $('xConnect').onclick = () => document.querySelector('.top [data-bwx] button')?.click();
  $('xLinkF').onsubmit = async (e) => {
    e.preventDefault(); const mine = ++turn, from = $('xName').value.trim(); keep('invite-from', from || null);
    $('xErr').textContent = ''; $('xGet').disabled = true; $('xGet').textContent = 'Making it…';
    const r = await fetch('/api/invite', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ general: true, from }) }).catch(() => null), j = r ? await r.json().catch(() => ({})) : {};
    if (mine !== turn) return; // another wallet was connected meanwhile
    $('xGet').disabled = false; $('xGet').textContent = 'Get my link';
    if (!r?.ok || !j.url) { $('xErr').textContent = j.error || 'That didn’t work. Check your connection and try again.'; return; }
    $('xPost').href = postLink(WORDS, j.url); $('xWords').textContent = WORDS; $('xUrl').textContent = j.url; $('xOut').hidden = false; $('xLinkF').hidden = true; $('xPost').focus();
  };
  $('xCopy').onclick = async () => { if (await copy($('xUrl').textContent)) { $('xCopy').textContent = 'Copied'; say('Copied. Paste it wherever your friends are.'); } else say('Copying didn’t work. Press and hold the link to copy it.'); };
  const draw = () => { $('xConnect').hidden = !!me; $('xLinkF').hidden = !me; $('xOut').hidden = true; $('xGet').disabled = false; $('xGet').textContent = 'Get my link'; $('xCopy').textContent = 'Copy link'; $('xErr').textContent = ''; };

  // ── 2. the file ──
  const how = (on) => { $('xHow').hidden = !on; $('xShow').setAttribute('aria-expanded', on); $('xShow').textContent = on ? 'Hide the steps' : $('x').classList.contains('back') ? 'Show all the steps' : 'Show me how'; };
  $('xShow').onclick = () => how($('xHow').hidden);
  const waiting = () => {
    const at = new Date(kept(ASKED) || NaN), on = !isNaN(at);
    $('x').classList.toggle('back', on); $('xBack').hidden = !on; $('xAsked').hidden = on;
    if (on) { $('xWhen').textContent = at.toLocaleDateString(undefined, { day: 'numeric', month: 'long' }); }
    how(false);
  };
  $('xAsked').onclick = () => { keep(ASKED, new Date().toISOString()); if (!kept(ASKED)) { say('This browser won’t remember it. Come back here when X tells you it’s ready.'); return; } waiting(); $('xBack').focus(); };
  $('xForget').onclick = () => { keep(ASKED, null); waiting(); $('xShow').focus(); };
  waiting(); draw();
  if ($('x').classList.contains('back')) $('phoneH').closest('.big').before($('x')); // they've come back for this, so it's first
  if (location.hash === '#x') $('x').scrollIntoView();
  return { wallet: (k) => { if (k === me) return; me = k; turn++; draw(); }, brought: () => { keep(ASKED, null); waiting(); } };
}

/** Where to start checking a list too long for one day, so tomorrow carries on from today. Only a place in the list is kept, never a number. */
export const place = (n, most, day, saved) => { if (n <= most) return 0; const from = saved?.day === day ? saved.from : saved?.to; return Number.isInteger(from) && from >= 0 ? from % n : 0; };
const PLACE = 'bfx-x-place';
export const placeKept = () => { try { return JSON.parse(kept(PLACE)); } catch { return null; } };
export const keepPlace = (p) => keep(PLACE, JSON.stringify(p));
