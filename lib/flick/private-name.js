/**
 * The name of a friend as it may be sent to our server. People save contacts under a phone number or an email, and Telegram gives a number when a contact has no name.
 * The page promises that numbers and emails are never sent, so a name that holds one is replaced whole. The page itself still shows the real one.
 * Used by friends.js before it sends, and by api/invite.js again, so an older page kept in a browser can't put one in a link.
 */
const LABEL = { x: 'X', facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', telegram: 'Telegram', tiktok: 'TikTok', youtube: 'YouTube', phone: 'phone' };
const plain = (v) => String(v ?? '').normalize('NFKC').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
/** True for an email anywhere in it, or seven digits or more with nothing between them but what people write inside a number. */
export const holdsContact = (name) => {
    const s = plain(name).replace(/\p{Nd}/gu, (d) => { const c = d.codePointAt(0); let z = c; while (/\p{Nd}/u.test(String.fromCodePoint(z - 1)) && c - z < 9) z--; return String((c - z) % 10); });
    return /[^\s@]+\s*@\s*[^\s@]+\.[^\s@]{2,}/.test(s) || /(?:\d[\s().\-–—‑/·+_]*){7,}/.test(s);
};
export const privateName = (name, network) => (network !== 'x' && holdsContact(name)) || (network === 'x' && /@.+\./.test(plain(name))) ? `A ${LABEL[network] ?? ''} contact`.replace('  ', ' ') : name;
