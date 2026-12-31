// An X archive, as X sends it: a .zip that holds every post, message and picture too, often far too big for a phone to open whole.
// So only the zip's list of contents is read, then the two lists of people. Nothing else in it is opened.
import { X_LISTS } from './friends.js';
/** Is this an X archive, going by the names of the files in it? */
export const isX = (paths) => paths.some((p) => X_LISTS.test(p) || /(^|\/)data\/(account|manifest|tweets?|profile)\.js$/.test(p));
const MOST = 100e6, PARTS = 20; // the most that's unpacked from one archive, over all its lists, and the most lists that are opened
const INDEX = 16e6; // the most of a zip's own list of contents that's read
const TOO_BIG = 'too big';
const view = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());
const big = (v, at) => Number(v.getBigUint64(at, true));

/** What's in a .zip, without reading what's in the files. Null when this browser or this zip can't be read this way, 'big' when it has too many files in it to list. */
export async function zipList(file) {
  if (typeof DecompressionStream !== 'function' || !file?.slice || file.size < 22) return null;
  try {
    const from = Math.max(0, file.size - 65557), end = await view(file, from, file.size);
    let e = end.byteLength - 22; while (e >= 0 && end.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return null;
    let n = end.getUint16(e + 10, true), size = end.getUint32(e + 12, true), at = end.getUint32(e + 16, true);
    if (n === 0xffff || size === 0xffffffff || at === 0xffffffff) { // over 4 GB, or over 65,535 files
      if (e < 20 || end.getUint32(e - 20, true) !== 0x07064b50) return null;
      const p = big(end, e - 12), z = await view(file, p, p + 56);
      if (z.getUint32(0, true) !== 0x06064b50) return null;
      n = big(z, 32); size = big(z, 40); at = big(z, 48);
    }
    if (at + size > file.size) return null;
    if (size > INDEX) return 'big';
    const d = await view(file, at, at + size), out = [], name = new TextDecoder();
    for (let p = 0, k = 0; k < n; k++) {
      if (d.getUint32(p, true) !== 0x02014b50) return null;
      const flags = d.getUint16(p + 8, true), how = d.getUint16(p + 10, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true);
      let packed = d.getUint32(p + 20, true), full = d.getUint32(p + 24, true), start = d.getUint32(p + 42, true);
      const path = name.decode(new Uint8Array(d.buffer, p + 46, nl));
      for (let x = p + 46 + nl, stop = x + xl; x + 4 <= stop;) {
        const id = d.getUint16(x, true), len = d.getUint16(x + 2, true); let v = x + 4;
        if (id === 1) { if (full === 0xffffffff) { full = big(d, v); v += 8; } if (packed === 0xffffffff) { packed = big(d, v); v += 8; } if (start === 0xffffffff) start = big(d, v); }
        x += 4 + len;
      }
      if (!path.endsWith('/')) out.push({ path, size: full, text: (most) => unpack(file, { start, packed, how, locked: flags & 1 }, most) });
      p += 46 + nl + xl + cl;
    }
    return out;
  } catch { return null; }
}
async function unpack(file, { start, packed, how, locked }, most = MOST) {
  const h = await view(file, start, start + 30);
  if (locked || h.getUint32(0, true) !== 0x04034b50 || (how !== 0 && how !== 8)) throw new Error('unreadable');
  const at = start + 30 + h.getUint16(26, true) + h.getUint16(28, true), part = file.slice(at, at + packed);
  const read = (how ? part.stream().pipeThrough(new DecompressionStream('deflate-raw')) : part.stream()).getReader(), to = new TextDecoder();
  let s = '', got = 0;
  for (;;) { // counted as it comes: a zip can say it's smaller than it is
    const { done, value } = await read.read(); if (done) return s + to.decode();
    if ((got += value.length) > most) { read.cancel().catch(() => {}); throw new Error(TOO_BIG); }
    s += to.decode(value, { stream: true });
  }
}
/**
 * The people in an X archive, and what's true about the rest of it, so nobody is told "there's nobody" when we can't know:
 *   unread  a list, or somebody in one, couldn't be read
 *   big     there was more than we open, so some of it wasn't looked at
 *   lists   which of the two lists were there: 'follower', 'following'
 */
export async function xPeople(files, read) {
  const own = files.filter((f) => X_LISTS.test(f.path)), texts = [], lists = [...new Set(own.map((f) => X_LISTS.exec(f.path)[2]))];
  let left = MOST, unread = false, big = own.length > PARTS;
  for (const f of own.slice(0, PARTS)) {
    if (f.size > left) { big = true; continue; }
    try {
      const t = await f.text(left);
      if (t.length > left) { big = true; break; }
      left -= t.length;
      const rows = JSON.parse(t.slice(t.indexOf('['))), what = X_LISTS.exec(f.path)[2];
      if (!Array.isArray(rows)) { unread = true; continue; }
      if (rows.some((r) => !/^\d{1,25}$/.test(String(r?.[what]?.accountId ?? '')))) unread = true;
      texts.push({ path: f.path, text: async () => t });
    } catch (e) { if (e?.message === TOO_BIG) { big = true; break; } unread = true; }
  }
  return { people: await read(texts), lists, unread, big };
}
/** What to tell somebody about their X file, or '' when all of it was read and there are people in it. */
export function xSaid({ people, lists, unread, big }) {
  if (big) return people.length ? 'Your X lists are bigger than this page can read, so some people are missing. Nothing’s wrong with your file.' : 'Your X lists are bigger than this page can read: it stops at 100 MB. Nothing’s wrong with your file.';
  if (unread) return people.length ? 'Some of the people in your X file couldn’t be read, so somebody may be missing.' : 'The lists of people in your X file couldn’t be read. If the download was cut short, download it from X again. If not, X may have changed its file, and we need to catch up.';
  if (people.length) return '';
  if (lists.length === 2) return 'There’s nobody in your X file: it says you follow nobody, and nobody follows you.';
  if (lists.length) return `The list of people ${lists[0] === 'follower' ? 'who follow you is empty, and the list of people you follow' : 'you follow is empty, and the list of people who follow you'} isn’t here. Choose the whole .zip, just as X sent it.`;
  return 'This is from X, but the lists of people aren’t in it. Choose the whole .zip, just as X sent it.';
}
