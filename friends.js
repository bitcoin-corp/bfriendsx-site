// bfriendsx.com/friends: read friends lists from network exports on this device, pick people, make invite links.
import { X_LISTS, friends, suggestMerges, telegramGroups } from '/lib/flick/index.js';
import { canPick, contacts, dial, givesAway, pick } from '/lib/flick/contacts.js';
import { blueskyTile } from '/friends-bluesky.js';
import { keepPlace, place, placeKept, xCard } from '/friends-x.js';
import { isX, xPeople, xSaid, zipList } from '/lib/flick/x-file.js';
import { ICONS, NAME, icon } from '/networks.js';
import { noName, privateName } from '/lib/flick/private-name.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const REL = { phonebook: 'in your contacts', contact: 'contact', chat: 'chatted', friend: 'friend', connection: 'connection', follower: 'follows you', following: 'you follow', mutual: 'follow each other' };

let all = [];
let groups = [];          // Telegram group chats
const picked = new Set(); // indexes into `all`
const shown = new Set(Object.keys(NAME));
let me = null;
let onb = new Set();      // indexes into `all` of friends already on b (linked their handle)
let claims = [];          // everybody who took an invite of yours
let claimed = new Set(); // network + '\n' + name of friends who accepted your invite
let twins = new Map();    // the same, for everyone in the list -> how many there are of them

// ── reading exports ──
const TEXT = 100e6, ZIP = 500e6; // the most this page reads at once: one file, and one .zip
const loosely = (f) => ({ path: f.relPath || f.webkitRelativePath || f.name, size: f.size, text: () => f.text() });
const asFiles = async (file) => {
  if (!/\.zip$/i.test(file.name)) return [loosely(file)];
  const zip = await JSZip.loadAsync(file);
  return Object.values(zip.files).filter((e) => !e.dir).map((e) => ({ path: e.name, size: e._data?.uncompressedSize ?? 0, text: () => e.async('string') }));
};
// A folder (picked or dropped) arrives as many loose files: read them together as one export.
async function open(list) {
  $('readErr').textContent = '';
  const loose = list.filter((f) => !/\.zip$/i.test(f.name));
  if (loose.length > 1) {
    const every = loose.map(loosely), ofX = isX(every.map((f) => f.path)) ? every.filter((f) => /(^|\/)data\//.test(f.path) || X_LISTS.test(f.path)) : [], rest = every.filter((f) => !ofX.includes(f));
    list = list.filter((f) => /\.zip$/i.test(f.name));
    if (ofX.length) list.push({ name: 'that folder', files: ofX });
    if (!ofX.length || rest.some((f) => /\.(vcf|csv|json|html)$/i.test(f.path) && !/(^|\/)(your archive\.html|assets\/.*)$/i.test(f.path))) list.push({ name: 'that folder', files: rest });
  }
  const seen = new Set(all.map((f) => f.network + '\n' + f.key));
  let added = 0;
  const smaller = 'export again with only contacts or friends, in JSON, without media.';
  for (const file of list) {
    // An X archive holds every post and picture too, so only its two lists are opened, however big the rest is.
    const isZip = !file.files && /\.zip$/i.test(file.name);
    let inside = file.files ?? (isZip ? await zipList(file) : [loosely(file)]);
    if (inside === 'big') { $('readErr').textContent = `${file.name} has more files in it than this page can list. Unzip it on a computer. If it’s from X, choose follower.js and following.js from its data folder. If not, drop the folder here.`; continue; }
    if (!inside && isZip && file.size <= ZIP) inside = await asFiles(file).catch(() => null); // an older browser
    if (inside && isX(inside.map((f) => f.path))) {
      const got = await xPeople(inside, friends);
      for (const f of got.people) { const k = 'x\n' + f.key; if (!seen.has(k)) { seen.add(k); all.push(f); added++; } }
      if (got.people.length) { shown.add('x'); x.brought(); }
      if (xSaid(got)) $('readErr').textContent = xSaid(got);
      continue;
    }
    if (/\.zip$/i.test(file.name) && file.size > ZIP) { $('readErr').textContent = `${file.name} is over 500 MB, which is more than this page reads. Unzip it on a computer and drop the folder here, or ${smaller}`; continue; }
    try {
      const every = file.files ?? await asFiles(file), fl = every.filter((f) => f.size <= TEXT), big = every.filter((f) => f.size > TEXT && /\.(json|js|html|csv|vcf)$/i.test(f.path)).map((f) => f.path.split('/').pop());
      const which = big.length > 1 ? `${big.length} files, which are` : `${big[0]}, which is`;
      const got = [...await friends(fl), ...await contacts(fl)];
      groups.push(...await telegramGroups(fl));
      if (big.length) $('readErr').textContent = got.length ? `We skipped ${which} over 100 MB, and read the rest. If somebody’s missing, ${smaller}` : `${which.replace(', which', '')} over 100 MB, which is more than this page reads. ${/\.vcf$/i.test(big[0]) ? 'Export your contacts again without photos, or one list at a time.' : 'For Telegram or Facebook, ' + smaller}`;
      if (!got.length && big.length) continue;
      if (!got.length) { $('readErr').textContent = `No friends list found in ${file.name}. Check it's the export with your friends or followers in it.`; continue; }
      for (const f of got) { const k = f.network + '\n' + f.key; if (!seen.has(k)) { seen.add(k); all.push(f); added++; } }
    } catch {
      $('readErr').textContent = `Couldn't read ${file.name}. Use the file exactly as it was sent to you.`;
    }
  }
  if (added) { view = 'all'; render(); toTop(); say(`${people(added)} added.`); lookup(); }
  else if (!$('readErr').textContent) say('Everyone in there is already in your list.');
  if ($('readErr').textContent) $('readErr').scrollIntoView({ block: 'center' });
}
// light up X friends who linked their account to a bWalletX (bmintx.com/link/x)
const A_DAY = 10000, AT_ONCE = 2500; // the server's limit for each wallet, and how many are asked about at a time
let check = null, turn = 0; // how that's going: { done, of, going, failed, full, net }
async function lookup() {
  const mine = ++turn, who = me, xs = all.map((f, i) => [f, i]).filter(([f]) => f.network === 'x');
  check = null; if (!me || !xs.length) return render();
  xs.sort(([a], [b]) => (a.key < b.key ? -1 : 1)); // the same list is asked about the same way each time, so it's only counted once
  const day = new Date().toISOString().slice(0, 10), from = place(xs.length, A_DAY, day, placeKept()), line = [...xs.slice(from), ...xs.slice(0, from)];
  check = { done: 0, of: xs.length, going: true }; render();
  while (check.done < Math.min(line.length, A_DAY)) {
    const part = line.slice(check.done, Math.min(check.done + AT_ONCE, A_DAY));
    const r = await fetch('/api/onb', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ x: part.map(([f]) => f.key) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (who !== me || mine !== turn) return; // it was asked for by the wallet before, or the list has grown since
    if (!r?.ok || !j?.x) { check.net = j?.limit === 'network'; check.failed = r?.status !== 429; check.full = r?.status === 429; break; }
    for (const [f, i] of part) { const h = Object.hasOwn(j.x, f.key) && j.x[f.key]; if (h?.handle) { f.handle = h.handle; f.name = '@' + h.handle; onb.add(i); } }
    check.done += part.length;
  }
  check.going = false; if (check.done < check.of && !check.failed) check.full = true;
  if (xs.length > A_DAY && check.done) keepPlace({ day, from, to: (from + check.done) % xs.length });
  const n = onb.size;
  $('onbX').textContent = n ? `${people(n)} from your X file ${n === 1 ? 'is' : 'are'} already here.` : '';
  render();
}
/** What's known about who's here, in words: never "nobody" when we haven't been able to ask. */
function asked() {
  if (!all.some((f) => f.network === 'x')) return '';
  const p = (t, b = '') => `<p class="note">${t}${b}</p>`, go = (d, t) => ` <button type="button" class="link" data-${d}>${t}</button>`;
  if (!me) return p('Connect bWalletX to see who from X is already here.', go('connect', 'Connect'));
  if (!check || check.going) return p('Checking who from X is already here…');
  const n = check.done.toLocaleString();
  if (check.failed) return p(check.done ? `We checked ${n} of ${check.of.toLocaleString()} X accounts, then it stopped.` : 'We couldn’t check who from X is already here.', go('recheck', 'Try again'));
  if (check.net) return p(`The network you’re on has used up today’s checks. Other people on it share them. ${check.done ? `${n} of your ${check.of.toLocaleString()} X accounts are done. ` : ''}Try again tomorrow, or from another network.`);
  if (check.full) return p(`We check up to ${A_DAY.toLocaleString()} X accounts a day. ${check.done ? `${n} of your ${check.of.toLocaleString()} are done.` : 'That’s used up for today.'} Open your file here again tomorrow to carry on.`);
  return onb.size ? '' : p('Nobody in your X file has linked their X account here yet.');
}
for (const id of ['files', 'dir']) $(id).onchange = (e) => { const l = [...e.target.files]; e.target.value = ''; if (l.length) open(l); }; // cleared, so the same file can be opened again
// dropped folders: walk them (webkitGetAsEntry), keeping each file's path inside the folder
const walk = (entry, base = '') => new Promise((done) => {
  if (entry.isFile) return entry.file((f) => { f.relPath = base + f.name; done([f]); }, () => done([]));
  const r = entry.createReader(), out = [];
  const next = () => r.readEntries(async (es) => {
    if (!es.length) return done((await Promise.all(out)).flat());
    for (const e of es) out.push(walk(e, base + entry.name + '/'));
    next();
  }, () => done([]));
  next();
});
// a file or folder can be dropped anywhere on the page
const files = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files'), over = (on) => document.body.classList.toggle('over', on);
addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); over(true); } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) over(false); });
addEventListener('drop', async (e) => {
  if (!files(e)) return; e.preventDefault(); over(false);
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), loose = [...e.dataTransfer.files];
  const list = entries.length ? (await Promise.all(entries.map((en) => walk(en)))).flat() : loose;
  if (list.length) open(list);
});

// ── what's drawn ──
let view = 'bring', picking = false, page = 0; const PAGE = 100; // a phone can't draw thousands at once
const made = new Map(); // index into `all` -> the invite made for them, until the page closes
const used = new Map(); // index -> what was done with it here. Never "sent": this page can't know that
let madeBy = null;      // the identity those invites are from
const B = '<svg viewBox="26 10 68 97" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M45 12V42.6A33 33 0 1 1 27 72V30ZM60 57a15 15 0 1 0 0 30a15 15 0 0 0 0-30Z"/></svg>';
const WHO = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-1a8 8 0 0 1 16 0v1"/></svg>';
const people = (n) => `${n.toLocaleString()} ${n === 1 ? 'person' : 'people'}`;
const names = new WeakMap();
// The name our server may see. One that looks like a number or email is replaced; the page says that this can miss some.
const sent = (f) => {
  const was = names.get(f); if (was?.of === f.name) return was.as;
  const n = f.name.slice(0, 200).replace(/[\u0000-\u001f\u007f]/g, '').trim(); // read no further than that: nobody's name is longer
  const own = f.network !== 'x' && givesAway(n, [f.phone].filter(Boolean), [f.email].filter(Boolean));
  const as = f.private || own || !n ? noName(f.network) : privateName(n, f.network).slice(0, 80).replace(/[\ud800-\udbff]$/, '').trim(); // the server cuts it the same way, so its answer matches
  names.set(f, { of: f.name, as }); return as;
};
const label = (f) => f.mine || f.name; // `mine`: what this person calls them. It never leaves the page: `sent` doesn't read it
const hidden = (f) => sent(f) === noName(f.network);
const unnamed = (f) => hidden(f) || (f.network === 'x' && !f.handle); // X gives account numbers only
// A gold b needs a linked X account, or an invite of yours that was taken, matched by the name it was made for. No name, no match.
// Never for Bluesky: anyone there can call themselves anything, so a matching name proves nothing.
// Nor for X: there it means a linked X account, and nothing else.
// Two people with one name on a network: it could be either, so neither.
const called = (f) => f.network + '\n' + sent(f);
const isHere = (f, i) => onb.has(i) || (f.network !== 'bluesky' && f.network !== 'x' && !hidden(f) && claimed.has(called(f)) && twins.get(called(f)) === 1);
// A first name to greet, only when it's plainly one: never a company, a number, or anything that could be read as a link.
const first = (f) => { const w = f.name.trim().split(/\s+/)[0]; return !unnamed(f) && f.person !== false && /^(@\w{1,15}|[\p{L}\p{M}'’-]{1,30})$/u.test(w) ? w : ''; };
const initials = (n) => n.replace(/^@/, '').split(/[\s._-]+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => [...w][0].toUpperCase()).join('');
const colour = (n) => { let h = 7; for (const c of n) h = (h * 31 + c.codePointAt(0)) % 360; return `linear-gradient(160deg,hsl(${h} 46% 43%),hsl(${h} 52% 23%))`; };
// Only what the export says: a company, or a year if it gives one, or how you know them.
const from = (f) => NAME[f.network] + ' · ' + (f.network === 'bluesky' ? '@' + f.handle : f.company ? f.company : f.since ? 'since ' + f.since.slice(0, 4) : REL[f.relation]);
let sayT; const say = (t) => { $('say').textContent = t; clearTimeout(sayT); sayT = setTimeout(() => { $('say').textContent = ''; }, Math.max(5000, t.length * 80)); };
const toTop = () => scrollTo(0, 0);
const focus = (q) => document.querySelector(q)?.focus();

const abc = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const visible = () => {
  const q = $('q').value.trim().toLowerCase(), has = (t) => (t ?? '').toLowerCase().includes(q);
  return all.map((f, i) => [f, i]).filter(([f]) => shown.has(f.network) && (!q || has(f.name) || has(f.mine) || has(f.handle) || has(f.company)))
    .sort(([a], [b]) => unnamed(a) - unnamed(b) || abc.compare(a.name, b.name)); // people we can't name go last
};
const text = (f, url) => `Hi${first(f) && ' ' + first(f)}, I'm moving my friends onto Bitcoin with bFriendsX. Here's your invite: ${url}`;
const send = (l, i) => {
  const f = all[i], t = encodeURIComponent(text(f, l.url)), to = f.phone && dial(f.phone), who = esc(label(f));
  return `<button type="button" class="main-do" data-copy="${i}" aria-label="Copy the link for ${who}">Copy link</button>`
    + (navigator.share ? `<button type="button" data-share="${i}" aria-label="Share the link for ${who}">Share</button>` : '')
    + (f.network === 'bluesky' ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${who} on Bluesky">Profile</a>` : '')
    + (f.email ? `<a data-used="${i}" data-how="email opened" aria-label="Email ${who}" href="mailto:${encodeURIComponent(f.email)}?subject=${encodeURIComponent('Come and join me on bWalletX')}&body=${t}">Email</a>` : '')
    + (to ? `<a data-used="${i}" data-how="text opened" aria-label="Text ${who}" href="sms:${encodeURIComponent(to)}?&body=${t}">Text</a>` : '');
};
const card = ([f, i]) => {
  const here = isHere(f, i), on = picked.has(i), who = esc(label(f)), un = f.network === 'x' && !f.handle;
  const see = un && !picking ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer" aria-label="See who ${who} is, on X">See who this is</a><button type="button" data-name="${i}" aria-label="${f.mine ? 'Change the name for' : 'Add a name for'} ${who}">${f.mine ? 'Change name' : 'Add a name'}</button>` : '';
  const act = here ? '<span class="here">Already here</span>'
    : picking && made.has(i) ? '<span class="has">Invite made</span>'
    : picking ? `<button type="button" class="pick" data-pick="${i}" aria-pressed="${on}" aria-label="Pick ${who}">${on ? 'Picked' : 'Pick'}</button>`
      : made.has(i) ? send(made.get(i), i) : `<button type="button" data-invite="${i}" aria-label="Invite ${who}">Invite</button>`;
  return `<li class="f${picking && on ? ' on' : ''}${see ? ' un' : ''}"><span class="face" aria-hidden="true" style="background:${colour(f.name)}">${((f.mine || !unnamed(f)) && esc(initials(label(f)))) || WHO}${here ? B : ''}</span><div class="who"><span><b><bdi>${who}</bdi></b><small>${f.mine ? esc(f.name) + ' · ' + REL[f.relation] : esc(from(f))}</small></span><div class="do">${act}${see}</div></div></li>`;
};
const paged = (rows) => { page = Math.min(page, Math.max(0, Math.ceil(rows.length / PAGE) - 1)); return rows.slice(page * PAGE, (page + 1) * PAGE); };
const pages = (n) => n > PAGE ? `<nav class="pages" aria-label="Pages"><button type="button" class="btn btn-ghost" data-page="-1"${page ? '' : ' disabled'}>Back</button><span>${(page * PAGE + 1).toLocaleString()} to ${Math.min(n, (page + 1) * PAGE).toLocaleString()} of ${n.toLocaleString()}</span><button type="button" class="btn btn-ghost" data-page="1"${(page + 1) * PAGE < n ? '' : ' disabled'}>Next</button></nav>` : '';
const cards = (rows) => `<ul class="cards">${paged(rows).map(card).join('')}</ul>` + pages(rows.length);
const head = (t, b = '') => `<div class="head"><h2 tabindex="-1">${t}</h2>${b}</div>`;

function render() {
  twins = new Map(); for (const f of all) twins.set(called(f), (twins.get(called(f)) ?? 0) + 1);
  const by = {}; for (const f of all) by[f.network] = (by[f.network] ?? 0) + 1;
  $('netsH').classList.toggle('hidden', !all.length);
  $('nets').innerHTML = Object.entries(by).map(([n, c]) => `<button type="button" data-n="${n}" aria-pressed="${shown.has(n)}">${icon(n)}${NAME[n]}<i>${c.toLocaleString()}</i></button>`).join('');
  const n = { all: all.length, here: all.filter(isHere).length, invited: made.size, groups: groups.length };
  for (const k in n) $('n-' + k).textContent = n[k] ? n[k].toLocaleString() : '';
  document.querySelectorAll('[data-view]').forEach((b) => { if (b.dataset.view === view) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); if (b.dataset.view !== 'bring') b.classList.toggle('hidden', !all.length || (b.dataset.view === 'groups' && !groups.length)); });
  $('bring').classList.toggle('hidden', view !== 'bring');
  if (all.length && document.body.classList.contains('new')) { $('otherTab').hidden = true; tabs?.postMessage('list'); }
  document.body.classList.toggle('new', !all.length);
  $('list').innerHTML = view === 'bring' ? '' : view === 'groups' ? drawGroups() : view === 'invited' ? drawInvites() : drawFriends();
  count();
}
function drawFriends() {
  const rows = visible(), here = rows.filter(([f, i]) => isHere(f, i));
  if (view === 'here') return asked() + head('Already here') + (here.length ? cards(here) : '<p class="note">Nobody from this list yet. You’ll see people here when they take your invite. From X, it’s people who’ve linked their X account.</p>') + (all.some((f) => hidden(f)) ? '<p class="note">People saved under a number or email won’t show here by themselves, because we’re never told who they are.</p>' : '') + (all.some((f) => f.network === 'bluesky') ? '<p class="note">People from Bluesky won’t show here either: a name there isn’t proof of who someone is.</p>' : '');
  const rest = rows.filter(([f, i]) => !isHere(f, i));
  return (picking ? '' : asked()) + (here.length && !picking ? head('Already here', here.length > 5 ? '<button type="button" class="link" data-view="here">See all</button>' : '') + `<ul class="cards">${here.slice(0, 5).map(card).join('')}</ul>` : '')
    + head(picking ? 'Pick who to invite' : 'Invite your friends', picking || !rest.length ? '' : '<button type="button" class="link" data-several>Pick several</button>')
    + (picking ? '' : '<p class="note">This list isn’t saved. It’s gone when you close the page.</p>' + unsure() + dupes())
    + (rest.length ? cards(rest) : `<p class="note">${here.length ? 'Everyone else here is already on b.' : 'Nobody matches.'}</p>`);
}
function unsure() {
  const who = [...claimed].filter((k) => twins.get(k) > 1 && !/^(bluesky|x)\n/.test(k)).map((k) => k.split('\n')).filter(([n, name]) => name !== noName(n));
  return who.slice(0, 3).map(([n, name]) => `<p class="note">Someone called <bdi>${esc(name)}</bdi> joined. You have more than one ${n === 'phone' ? 'in your phone contacts' : 'from ' + NAME[n]}, so we can’t tell you which.</p>`).join('');
}
let twice = { n: -1 }; // worked out again only when the list grows
function dupes() {
  if (twice.n !== all.length) twice = { n: all.length, d: suggestMerges(all.filter((f) => !unnamed(f))) };
  const d = twice.d;
  return d.length ? `<p class="note">${people(d.length)} ${d.length === 1 ? 'seems' : 'seem'} to be on more than one network, such as ${d.slice(0, 2).map((g) => `<bdi>${esc(g[0].name)}</bdi>`).join(' and ')}. They only need one invite.</p>` : '';
}
let naming = -1;
function askName(i) { naming = i; $('nameH').textContent = `Who is ${all[i].name}?`; $('nameN').value = all[i].mine ?? ''; $('nameIt').showModal(); $('nameN').focus(); }
$('nameNo').onclick = () => $('nameIt').close();
$('nameF').onsubmit = (e) => { e.preventDefault(); all[naming].mine = $('nameN').value.replace(/[\p{Cc}\p{Bidi_Control}]/gu, '').trim() || undefined; $('nameIt').close(); render(); focus(`[data-name="${naming}"]`); };
/** People who came by the link you posted: only what they typed themselves, so it's shown as that. */
function joined() {
  const by = claims.filter((c) => c.network === 'link'), said = by.filter((c) => c.said), rest = by.length - said.length;
  $('xJoined').innerHTML = !by.length ? '' : `<h4>Joined with your link</h4>` + (said.length ? `<ul>${said.slice(0, 200).map((c) => `<li><bdi>${esc(c.name)}</bdi></li>`).join('')}</ul><p class="small">These are the names they gave.${said.length > 200 ? ' The newest 200 are shown.' : ''}</p>` : '') + (rest ? `<p class="small">${people(rest)} joined without giving a name.</p>` : '');
}
function drawGroups() {
  const full = groups.filter((g) => g.members.length), bare = groups.length - full.length;
  return head('Group chats') + '<p class="note">Pick a group to invite everyone in it.</p><ul class="rows">' + full.map((g) => `<li>${icon('telegram')}<span class="nm"><bdi>${esc(g.name)}</bdi><small>Telegram · ${people(g.members.length)}</small></span><div class="do"><button type="button" data-g="${groups.indexOf(g)}" aria-label="Pick everyone in ${esc(g.name)}">Pick them</button></div></li>`).join('') + '</ul>'
    + (bare ? `<p class="note">${bare} more came with only your own messages, so we can’t see who’s in ${bare === 1 ? 'it' : 'them'}. Export again from Telegram with “Only my messages” unticked under Private groups.</p>` : '');
}
function drawInvites() {
  if (!made.size) return head('Invites') + '<p class="note">None made yet. Go to All friends and press Invite.</p>';
  return head('Invites', '<button type="button" class="link" data-copyall>Copy all</button>') + '<p class="note">Send each person their own link. The links are only on this page, so send them, or copy them somewhere, before you close it.</p><ul class="rows">'
    + paged([...made]).map(([i, l]) => `<li>${icon(l.network, 24)}<span class="nm"><bdi>${esc(label(all[i]))}</bdi><small>${NAME[l.network]}<span data-was="${i}">${used.has(i) ? ' · ' + used.get(i) : ''}</span></small></span><div class="do">${isHere(all[i], i) ? '<span class="here">Already here</span>' : send(l, i)}</div></li>`).join('') + '</ul>' + pages(made.size);
}
// Everybody "Pick all" picks, on every page of the list. X people we have no name for are picked one by one.
const able = () => visible().filter(([f, i]) => !isHere(f, i) && !made.has(i) && (f.network !== 'x' || f.handle)).map(([, i]) => i);
function count() {
  $('foot').classList.toggle('hidden', !picking);
  $('picked').textContent = `${picked.size.toLocaleString()} picked`;
  $('make').disabled = !picked.size;
  if (picking) { const n = able().length; $('all').textContent = `Pick all ${n.toLocaleString()}`; $('all').classList.toggle('hidden', !n); }
  $('make').textContent = picked.size ? `Make ${picked.size.toLocaleString()} invite${picked.size === 1 ? '' : 's'}` : 'Make invites';
}

// ── invites ──
const MAX = 500;
/** Makes invites for these friends. Says what went wrong, and gives back whether every one was made. */
async function invite(which) {
  if (!me) { say('Connect bWalletX first, so your friends know the invite is from you.'); return false; }
  let short = 0; const who = me;
  for (let k = 0; k < which.length; k += MAX) {
    const part = which.slice(k, k + MAX);
    if (which.length > MAX) say(`Making invites ${(k + 1).toLocaleString()} to ${(k + part.length).toLocaleString()} of ${which.length.toLocaleString()}…`);
    const r = await fetch('/api/invite', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ friends: part.map((i) => ({ name: sent(all[i]), network: all[i].network })) }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (who !== me || (j.from && j.from !== who)) { say('Your bWalletX changed before the invites came back, so they weren’t kept. Make them again.'); if (who === me) again(); return false; }
    if (!r?.ok || !Array.isArray(j.links)) { say((k ? `${k.toLocaleString()} were made, then it stopped. ` : '') + (j.error || 'That didn’t work. Check your connection and try again.')); return false; }
    const left = [...part]; // each friend once: two contacts saved under numbers are sent under the same name
    for (const l of j.links) { const at = left.findIndex((i) => sent(all[i]) === l.name && all[i].network === l.network); if (at >= 0) made.set(left.splice(at, 1)[0], l); }
    short += left.length; madeBy = me;
  }
  if (short) say(short === which.length ? 'That invite couldn’t be made. Try again later.' : `${short.toLocaleString()} of these couldn’t be made. Try those again later.`);
  return !short;
}
const mark = (i, how) => { used.set(i, how); const el = document.querySelector(`[data-was="${i}"]`); if (el) el.textContent = ' · ' + how; };
// Leaving with invites nobody has been given would lose them. Email and Text open other apps, which some browsers count as leaving.
let quiet = 0;
addEventListener('beforeunload', (e) => { if (Date.now() > quiet && [...made.keys()].some((i) => !used.has(i) && !isHere(all[i], i))) { e.preventDefault(); e.returnValue = ''; } });

// ── the phone's own picker, where the browser has one ──
const add = (got) => { const seen = new Set(all.map((f) => f.network + '\n' + f.key)); let n = 0; for (const f of got) { const k = f.network + '\n' + f.key; if (!seen.has(k)) { seen.add(k); all.push(f); n++; } } return n; };
// On a phone, connecting opens the bWalletX app, which can come back in a new tab without this one's list. So it's offered before a list is opened, once.
// A wallet inside this browser connects right here, and then there's nothing to ask.
const C = window.bWalletXConnect; let ask = !!C?.isTouchDevice?.(), then = null;
if (ask) C.discoverBwalletX?.(800).then((f) => { if (f?.wallet) ask = false; }).catch(() => {});
const connectFirst = (go) => { if (!ask || me || !$('connectFirst').showModal) return go(); then = go; $('connectFirst').showModal(); };
$('connectGo').onclick = () => { $('connectFirst').close(); document.querySelector('[data-bwx] button')?.click(); };
$('connectNot').onclick = () => { ask = false; $('connectFirst').close(); then?.(); };
// Tabs only tell each other whether they have a list open. Nothing from the list is said, and nothing is stored.
let tabs = null;
const hear = () => {
  if (tabs || !window.BroadcastChannel) return; tabs = new BroadcastChannel('bfriendsx-friends');
  tabs.onmessage = ({ data }) => { if (data === 'list?') { if (all.length) tabs.postMessage('list'); } else if (data === 'list') $('otherTab').hidden = !!all.length; else if (data === 'gone') { $('otherTab').hidden = true; tabs.postMessage('list?'); } };
  tabs.postMessage(all.length ? 'list' : 'list?');
};
addEventListener('pageshow', hear); addEventListener('pagehide', () => { if (all.length) tabs?.postMessage('gone'); tabs?.close(); tabs = null; }); hear();

// Which steps come first is a guess from the browser, so the others are always one press away.
const way = canPick() ? 'pick' : /iPhone|iPod/.test(navigator.userAgent) ? 'iphone' : /Android/.test(navigator.userAgent) ? 'android' : 'computer';
if (way !== 'computer') $('cardFile').textContent = 'Choose my contacts file';
$('waysGo').textContent = { pick: 'Use a contacts file instead', computer: 'My contacts are on an iPhone or Android phone' }[way] ?? 'My contacts are somewhere else';
if (way === 'pick') { $('cardFile').classList.add('hidden'); $('waysFile').classList.remove('hidden'); } else { const w = document.querySelector(`[data-way=${way}]`); $('steps').append(w.querySelector('ol')); w.remove(); }
const toggle = (b) => { const on = b.getAttribute('aria-expanded') !== 'true', el = $(b.getAttribute('aria-controls')); b.setAttribute('aria-expanded', on); el.hidden = !on; if (on) el.scrollIntoView({ block: 'nearest' }); };
$('waysGo').onclick = () => toggle($('waysGo'));
document.body.classList.toggle('icons', ICONS); // the look of the tiles
for (const t of document.querySelectorAll('.tile')) t.insertAdjacentHTML('afterbegin', icon(t.dataset.tile, 34));
$('tiles').addEventListener('click', (e) => { const t = e.target.closest('.tile'); if (!t) return; for (const o of document.querySelectorAll('.tile[aria-expanded=true]')) if (o !== t) toggle(o); toggle(t); });
const CARDS = '.vcf,text/vcard,text/x-vcard,text/directory';
$('bring').addEventListener('click', (e) => { const k = e.target.closest('[data-file]')?.dataset.file; if (k) connectFirst(() => {
  if (k === 'dir') return $('dir').click(); $('files').accept = k === 'contacts' ? CARDS : k === 'x' ? '.zip,.js,application/zip,text/javascript' : CARDS + ',.zip,.csv,.json,.html,application/zip,text/csv,application/json,text/html'; $('files').click();
}); });
if (way === 'pick') {
  $('pickP').classList.remove('hidden'); $('pickPhone').classList.remove('hidden');
  $('pickPhone').onclick = () => connectFirst(async () => {
    let got; try { got = await pick(); } catch { say('Your phone didn’t open its contacts. Try again, or open a contacts file.'); return; }
    if (!got.length) return; // closed without choosing, or nobody with a number or email
    const n = add(got); if (n) { shown.add('phone'); view = 'all'; render(); toTop(); }
    say(n ? `${people(n)} added.` : 'Already in your list.');
  });
}

// ── Bluesky, a part of its own: without these lines and the import above, its tile isn't there and the rest works the same ──
blueskyTile({ add, say, people, first: connectFirst, bringing: () => view === 'bring', found: () => { shown.add('bluesky'); if (view === 'bring') { view = 'all'; page = 0; toTop(); } render(); } });

// ── presses ──
const several = (on) => { picking = on; if (!on) picked.clear(); };
const copy = async (t) => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };
$('xH').insertAdjacentHTML('afterbegin', icon('x', 30));
const x = xCard({ say, copy });
document.querySelector('.cols').addEventListener('click', async (e) => {
  const a = e.target.closest('a[data-used]'); if (a) { quiet = Date.now() + 1500; mark(+a.dataset.used, a.dataset.how); return; }
  const b = e.target.closest('button'); if (!b || !Object.keys(b.dataset).length) return; const d = b.dataset; $('say').textContent = '';
  if (d.view) { const link = b.matches('.link'); view = d.view; $('readErr').textContent = ''; if (view !== 'all') several(false); page = 0; render(); toTop(); if (link) focus('#list h2'); }
  else if (d.n) { if (shown.has(d.n)) shown.delete(d.n); else shown.add(d.n); if (view !== 'here') view = 'all'; page = 0; render(); focus(`[data-n="${d.n}"]`); }
  else if ('several' in d) { several(true); render(); focus('#list h2'); }
  else if (d.page) { page += +d.page; render(); toTop(); focus('#list .head:last-of-type h2'); }
  else if ('connect' in d) document.querySelector('.top [data-bwx] button')?.click();
  else if ('recheck' in d) lookup();
  else if (d.name) askName(+d.name);
  else if (d.pick) { const i = +d.pick; if (picked.has(i)) picked.delete(i); else picked.add(i); const on = picked.has(i); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Picked' : 'Pick'; b.closest('.f').classList.toggle('on', on); count(); }
  else if (d.invite) { b.disabled = true; b.textContent = 'Making…'; const ok = await invite([+d.invite]); render(); if (ok) say('Invite ready. Now send it to them.'); focus(ok ? `[data-copy="${d.invite}"]` : `[data-invite="${d.invite}"]`); }
  else if (d.copy) { const url = made.get(+d.copy).url; if (await copy(url)) { b.textContent = 'Copied'; mark(+d.copy, 'link copied'); say('Copied. Paste it to them in a message.'); } else say(`Copying didn’t work. Here’s the link: ${url}`); }
  else if (d.share) { const i = +d.share; navigator.share({ title: 'bFriendsX invite', text: `Come and join me on bWalletX${first(all[i]) && ', ' + first(all[i])}.`, url: made.get(i).url }).then(() => mark(i, 'shared')).catch(() => {}); }
  else if ('copyall' in d) { if (await copy([...made].map(([i, l]) => `${all[i].network === 'bluesky' ? '@' + all[i].handle : label(all[i])} (${NAME[l.network]}): ${l.url}`).join('\n'))) { b.textContent = 'Copied'; for (const i of made.keys()) if (!used.has(i)) mark(i, 'link copied'); say(`${made.size.toLocaleString()} ${made.size === 1 ? 'link' : 'links'} copied, with names.`); } else say('Copying didn’t work. Copy them one at a time.'); }
  else if (d.g) {
    const at = new Map(all.map((f, i) => [f.network + '\n' + f.key, i]));
    for (const m of groups[+d.g].members) {
      let i = at.get('telegram\n' + m.userId);
      if (i === undefined) { i = all.push({ network: 'telegram', key: m.userId, name: m.name, handle: null, url: null, email: null, company: null, phone: null, relation: 'chat', since: null }) - 1; at.set('telegram\n' + m.userId, i); }
      if (!isHere(all[i], i) && !made.has(i)) picked.add(i);
    }
    picking = true; view = 'all'; render(); toTop(); focus('#list h2');
  }
});
$('q').oninput = () => { if (all.length && view !== 'here') view = 'all'; page = 0; render(); };
$('all').onclick = () => { for (const i of able()) picked.add(i); render(); };
$('none').onclick = () => { several(false); render(); focus('[data-several]'); };
$('make').onclick = async () => {
  $('make').disabled = true; const want = [...picked].filter((i) => !made.has(i)), ok = await invite(want);
  for (const i of made.keys()) picked.delete(i);
  if (ok) { several(false); view = 'invited'; page = 0; toTop(); say(`${want.length.toLocaleString()} ${want.length === 1 ? 'invite' : 'invites'} ready. Now send them.`); }
  render(); if (ok) focus('#list h2');
};

// ── wallet ──
const loadClaims = (who = me) => fetch('/api/claims', { credentials: 'same-origin' }).then((r) => r.ok ? r.json() : { claims: [] }).then((j) => {
  if (who !== me || (j.from && j.from !== who)) return; // asked for by the wallet before
  claims = j.claims; claimed = new Set(j.claims.map((c) => c.network + '\n' + c.name));
  $('onb').textContent = j.claims.length ? `${j.claims.length.toLocaleString()} ${j.claims.length === 1 ? 'friend has' : 'friends have'} joined you on b.` : '';
  joined(); if (all.length) render();
}).catch(() => {});
const setMe = (k) => {
  if ((k || null) !== me) { // nothing one wallet was told is left for the next
    claims = []; joined(); claimed = new Set(); check = null; turn++; $('onb').textContent = ''; $('onbX').textContent = '';
    for (const i of onb) if (all[i].network === 'x') Object.assign(all[i], { name: `X user ${all[i].key}`, handle: null }); onb = new Set();
  }
  me = k || null; x.wallet(me); if (!me) { render(); return; }
  if (madeBy && madeBy !== me) { made.clear(); used.clear(); madeBy = null; say('You connected a different bWalletX, so the invites made before are gone from this page. Links you already sent still work.'); }
  render();
  loadClaims(); if (all.length) lookup();
};
const h = new URLSearchParams(location.hash.slice(1));
if (h.get('linked') === 'x') $('onb').textContent = `@${h.get('handle')} is linked. Friends who bring their X follows will find you.`;
document.addEventListener('bfriendsx-wallet', (e) => setMe(e.detail.identityKey));
document.addEventListener('bfriendsx-wallet-off', () => setMe(null));
// who the session says is connected: at the start, and when an answer turns out to be somebody else's
const again = () => fetch('/api/bwalletx/session', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => { if (j.identityKey && j.identityKey !== me) setMe(j.identityKey); }).catch(() => {});
again();

render();
