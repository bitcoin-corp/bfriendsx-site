// An X archive, as X sends it: a .zip that holds every post, message and picture too, often far too big for a phone to open whole.
// So only the zip's list of contents is read, then the two lists of people. Nothing else in it is opened.
import { X_LISTS } from './friends.js';
/** Is this an X archive, going by the names of the files in it? */
export const isX = (paths) => paths.some((p) => X_LISTS.test(p) || /(^|\/)data\/(account|manifest|tweets?|profile)\.js$/.test(p));
const MOST = 100e6; // the most one list may hold when unpacked
const view = async (file, from, to) => new DataView(await file.slice(from, to).arrayBuffer());
const big = (v, at) => Number(v.getBigUint64(at, true));

/** What's in a .zip, without reading what's in the files. Null when this browser or this zip can't be read this way. */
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
    if (size > MOST || at + size > file.size) return null;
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
      if (!path.endsWith('/')) out.push({ path, size: full, text: () => unpack(file, { start, packed, how, locked: flags & 1 }) });
      p += 46 + nl + xl + cl;
    }
    return out;
  } catch { return null; }
}
async function unpack(file, { start, packed, how, locked }) {
  const h = await view(file, start, start + 30);
  if (locked || h.getUint32(0, true) !== 0x04034b50 || (how !== 0 && how !== 8)) throw new Error('unreadable');
  const at = start + 30 + h.getUint16(26, true) + h.getUint16(28, true), part = file.slice(at, at + packed);
  const read = (how ? part.stream().pipeThrough(new DecompressionStream('deflate-raw')) : part.stream()).getReader(), to = new TextDecoder();
  let s = '', got = 0;
  for (;;) { // counted as it comes: a zip can say it's smaller than it is
    const { done, value } = await read.read(); if (done) return s + to.decode();
    if ((got += value.length) > MOST) { read.cancel().catch(() => {}); throw new Error('too big'); }
    s += to.decode(value, { stream: true });
  }
}
/** The people in an X archive's own files, and what to say if there are none: `broken` when a list is there but can't be read, `lists` for how many lists there were. */
export async function xPeople(files, read) {
  const own = files.filter((f) => X_LISTS.test(f.path)), texts = [];
  for (const f of own) { const t = await f.text(); texts.push({ path: f.path, text: async () => t }); }
  const bad = (t) => { try { return !Array.isArray(JSON.parse(t.slice(t.indexOf('[')))); } catch { return true; } };
  let broken = 0; for (const t of texts) if (bad(await t.text())) broken++;
  return { people: await read(texts), lists: own.length, broken };
}
