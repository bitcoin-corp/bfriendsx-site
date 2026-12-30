// Phone contacts: a .vcf file (iPhone, iCloud, Android, Google, Outlook), or the phone's own picker where the browser has one.
// Read on the device. Numbers and emails are only used to open the person's own text and mail apps.
import { holdsContact } from './private-name.js';
/** Quoted-printable and base64, as older phones write them. `sure` is false when it can't be read for certain: then the name isn't sent. */
const decode = (v, how) => {
  const code = (/ENCODING="?([\w-]+)/i.exec(how)?.[1] ?? (/(^|;)BASE64/i.test(how) ? 'B' : /(^|;)QUOTED-PRINTABLE/i.test(how) ? 'Q' : '')).toUpperCase(), set = /CHARSET="?([\w-]+)/i.exec(how)?.[1] ?? 'utf-8';
  if (!code || /^[78]BIT$/.test(code)) return { v, sure: true };
  try {
    if (code[0] !== 'B' && code[0] !== 'Q') return { v, sure: false };
    const bytes = code[0] === 'B' ? [...atob(v.replace(/\s/g, ''))].map((c) => c.charCodeAt(0)) : [...v.matchAll(/=([0-9A-F]{2})|([\s\S])/giu)].flatMap((m) => m[1] ? [parseInt(m[1], 16)] : [...new TextEncoder().encode(m[2])]);
    return { v: new TextDecoder(set, { fatal: true }).decode(new Uint8Array(bytes)), sure: true };
  } catch { return { v, sure: false }; }
};
const plain = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\:])/g, '$1').replace(/\s+/g, ' ').trim();
const parts = (v) => v.replace(/\\;/g, '\u0001').split(';').map((x) => x.replace(/\u0001/g, ';')); // no lookbehind: older iPhones can't read a page that uses it
/** The number to text, or null when it can't be read for certain: extensions come off, "+44 (0)20" loses its (0), and "1-800-FLOWERS" isn't guessed at. */
export const dial = (v) => { const s = String(v ?? '').replace(/^(\s*\+.*?)\(0\)/, '$1').replace(/(;|,|#|\s*(ext|x)\.?\s*\d).*$/i, ''); return /\p{L}/u.test(s) ? null : s.replace(/[^+0-9]/g, '') || null; };
const digits = (v) => String(v).replace(/\D/g, '');
/** Does what's shown as the name give away any of this person's own numbers or emails? Short numbers too, which privateName alone would let through. */
export const givesAway = (who, phones, emails) => holdsContact(who) || emails.some((e) => { const w = who.toLowerCase(), l = e.toLowerCase(), front = l.split('@')[0]; return w.includes(l) || (front.length > 4 && /[\d._+-]/.test(front) && w.includes(front)); })
  || phones.some((p) => { const n = digits(p), w = digits(who); return n.length > 2 && w.length > 2 && (w.includes(n) || (n.endsWith(w) && w.length > 4)); });
export const person = ({ name, nick, company, phones, emails, sure = true }) => {
  const phone = phones[0] ?? null, email = emails[0] ?? null;
  if (!phone && !email) return null;
  const who = (name || nick || company || phone || email).slice(0, 200);
  // The name is in the key because families share a number.
  return { network: 'phone', key: `${phone ? dial(phone) ?? phone : email.toLowerCase()}\n${who.toLowerCase()}`, name: who, private: !sure || givesAway(who, phones, emails), person: !!(name || nick), handle: null, url: null, email, company: (name || nick) && company ? company : null, phone, relation: 'phonebook', since: null };
};
export function vcards(text) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n'), out = [];
  let c = null;
  for (let i = 0; i < lines.length; i++) {
    const m = /^(?:[\w-]+\.)?([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(lines[i]); if (!m) continue;
    const key = m[1].toUpperCase(); let v = m[3];
    if (key === 'BEGIN' && /^vcard$/i.test(v.trim())) { c = { fn: '', n: '', nick: '', phones: [], emails: [], company: '', sure: true }; continue; }
    if (!c) continue;
    if (key === 'END') { const p = person({ ...c, name: c.fn || c.n }); if (p) out.push(p); c = null; continue; }
    if (!/^(FN|N|NICKNAME|TEL|EMAIL|ORG)$/.test(key)) continue;
    if (/QUOTED-PRINTABLE/i.test(m[2])) while (v.endsWith('=') && i + 1 < lines.length) v = v.slice(0, -1) + lines[++i];
    const d = decode(v, m[2]); v = d.v; if (!d.sure) c.sure = false;
    if (key === 'FN') c.fn ||= plain(v);
    else if (key === 'N') { const [last = '', first = ''] = parts(v); c.n ||= plain(`${first} ${last}`); }
    else if (key === 'NICKNAME') c.nick ||= plain(v);
    else if (key === 'TEL') { const t = plain(v.replace(/^tel:/i, '')); if (/\d{3}/.test(digits(t))) c.phones.push(t); }
    else if (key === 'EMAIL') { const e = plain(v.replace(/^mailto:/i, '')); if (e.includes('@')) c.emails.push(e); }
    else if (key === 'ORG') c.company ||= plain(parts(v)[0]);
  }
  return out;
}
// Chat exports carry contact cards that were sent in messages. Those aren't the person's own contacts.
export const contacts = async (files) => (await Promise.all(files.filter((f) => /\.vcf$/i.test(f.path) && !/(^|\/)(chats?|messages?|inbox)(_\d+)?\//i.test(f.path)).map(async (f) => vcards(await f.text())))).flat();
export const canPick = () => 'contacts' in navigator && 'ContactsManager' in window;
export const pick = async () => (await navigator.contacts.select(['name', 'tel', 'email'], { multiple: true })).map((p) => person({ name: plain(p.name?.find(Boolean) ?? ''), nick: '', company: '', phones: (p.tel ?? []).filter(Boolean), emails: (p.email ?? []).filter(Boolean) })).filter(Boolean);
