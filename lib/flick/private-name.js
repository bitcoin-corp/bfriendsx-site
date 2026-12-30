/**
 * The name of a friend as it may be sent to our server. People save contacts under a phone number or an email, and Telegram gives a number when a contact has no name.
 * We don't ask for numbers or emails, so a name that looks like one is replaced whole before it's sent. The page itself still shows the real one.
 * It refuses widely on purpose: a name hidden by mistake costs little. It can still miss one, such as a short number or one written in words, and the page says so.
 * Used by friends.js before it sends, and by api/invite.js again, so an older page kept in a browser can't put one in a link.
 */
const LABEL = { x: 'X', facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', telegram: 'Telegram', tiktok: 'TikTok', youtube: 'YouTube', phone: 'phone', bluesky: 'Bluesky' };
const MOST = 200; // letters read of any name
const plain = (v) => String(v ?? '').slice(0, MOST).replace(/[ⓐⒶ]/g, '@').normalize('NFKC').replace(/\p{Cf}/gu, ''); // hidden characters out: a number can be split by them
const SAID = new Set(['zero', 'oh', 'nought', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']);
/** How many digits there are, in any script and whatever stands between them, spelled-out ones too. */
const digits = (s) => (s.match(/\p{N}|[零〇一二三四五六七八九]/gu) ?? []).length + (s.toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => SAID.has(w)).length;
const AT = /\S\s*@\s*\S|[([{<*|-]\s*(at|arroba)\s*[)\]}>*|-]|(^|[^\p{L}])(at|arroba)[^\p{L}].*([^\p{L}]dot([^\p{L}]|$)|\.\p{L}{2,})|[([{<]\s*(dot|\.)\s*[)\]}>]/iu;
const SITE = /[\p{L}\d]\s?\.\s?(com|net|org|co|uk|io|me|edu|gov|info|biz|eu|de|fr|es|it|nl|ie|au|ca|us|in|br|jp|pl|ch|se|no|app|dev|xyz)(?![\p{L}\d])|(^|[^\p{L}])(gmail|googlemail|hotmail|yahoo|icloud|protonmail)([^\p{L}]|$)/iu;
const CODED = /=[0-9a-f]{2}|=\?|%[0-9a-f]{2}|&#?\w+;|\\[ux][0-9a-f]{2}/i;
/** Text that is really something else written in base64: hidden if what it says is a number or email, or if it's long and says anything at all. */
const wrapped = (s) => s.split(/\s+/).some((w) => {
    if (!/^[\w+/-]{8,}={0,2}$/.test(w)) return false;
    let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(w.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))); } catch { return false; }
    return !/\p{Cc}/u.test(t) && (w.length >= 16 || holdsContact(t));
});
/** True if this is, holds, or could be hiding an email or a number: an @ or "at … dot" inside it, five digits or more, or text in a code. */
export const holdsContact = (name) => { const s = plain(name).replace(/_+/g, (u) => u + ' '); return AT.test(s) || digits(s) >= 5 || CODED.test(s) || wrapped(plain(name)); };
/** What we call somebody whose name we may not see. */
export const noName = (network) => `A ${LABEL[network] ?? ''} contact`.replace('  ', ' ');
// X gives a handle or an account number, never a phone number. A Bluesky name can be a web address, and is public there.
const fine = (name, network) => network === 'x' && /^(@\w{1,20}|X user \d{1,25})$/.test(name);
export const privateName = (name, network) => fine(name, network) || !(holdsContact(name) || (network !== 'bluesky' && SITE.test(plain(name)))) ? name : noName(network);
