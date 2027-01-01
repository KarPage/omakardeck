// Tiny READ-ONLY reader for Chromium's localStorage (a LevelDB database). Pure Node, no dependencies, no writes.
// Reads the table files (*.ldb / *.sst: uncompressed or Snappy blocks) and the write-ahead log (*.log, incl.
// Chromium's Snappy-compressed log records) and returns the newest value for one exact user key.
// It never opens the database's LOCK file and never writes; callers copy the folder first.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function varint(b, i) { let r = 0, s = 0; for (;;) { const c = b[i++]; r += (c & 0x7f) * 2 ** s; s += 7; if (!(c & 0x80)) return [r, i]; if (s > 63) throw new Error('varint'); } }

function snappy(b) {
  let [n, i] = varint(b, 0); const out = Buffer.alloc(n); let o = 0;
  while (i < b.length) {
    const t = b[i++]; const k = t & 3;
    if (k === 0) {
      let l = t >> 2;
      if (l >= 60) { const nb = l - 59; l = b.readUIntLE(i, nb); i += nb; }
      l += 1; b.copy(out, o, i, i + l); i += l; o += l;
    } else {
      let l, off;
      if (k === 1) { l = ((t >> 2) & 7) + 4; off = ((t >> 5) << 8) | b[i]; i += 1; }
      else if (k === 2) { l = (t >> 2) + 1; off = b.readUInt16LE(i); i += 2; }
      else { l = (t >> 2) + 1; off = b.readUInt32LE(i); i += 4; }
      for (let j = 0; j < l; j++) { out[o] = out[o - off]; o++; }
    }
  }
  return out.subarray(0, o);
}

function block(b, off, size) {
  const d = b.subarray(off, off + size); const type = b[off + size];
  if (type === 0) return d;
  if (type === 1) return snappy(d);
  throw new Error('block compression ' + type);
}
function entries(blk, fn) {
  const n = blk.readUInt32LE(blk.length - 4);
  const end = blk.length - 4 - 4 * n;
  let i = 0, prev = Buffer.alloc(0);
  while (i < end) {
    let sh, ns, vl;
    [sh, i] = varint(blk, i); [ns, i] = varint(blk, i); [vl, i] = varint(blk, i);
    const key = Buffer.concat([prev.subarray(0, sh), blk.subarray(i, i + ns)]); i += ns;
    const val = blk.subarray(i, i + vl); i += vl;
    prev = key; fn(key, val);
  }
}
function* table(path) {
  const b = readFileSync(path);
  if (b.length < 48) return;
  const foot = b.subarray(b.length - 48); let i = 0, moff, msz, ioff, isz;
  [moff, i] = varint(foot, i); [msz, i] = varint(foot, i); [ioff, i] = varint(foot, i); [isz, i] = varint(foot, i);
  const handles = [];
  entries(block(b, ioff, isz), (k, h) => { let o, s, j = 0; [o, j] = varint(h, j); [s] = varint(h, j); handles.push([o, s]); });
  for (const [o, s] of handles) { const out = []; entries(block(b, o, s), (k, v) => out.push([k, v])); yield* out; }
}
const LOG_BLOCK = 32768;
function* log(path) {
  const b = readFileSync(path); let i = 0; let frag = [];
  while (i + 7 <= b.length) {
    const left = LOG_BLOCK - (i % LOG_BLOCK);
    if (left < 7) { i += left; continue; }
    const len = b.readUInt16LE(i + 4), type = b[i + 6];
    if (len === 0 && type === 0) { i += left; continue; }
    let data = b.subarray(i + 7, i + 7 + len); i += 7 + len;
    if (type === 2) { frag = [data]; continue; }
    if (type === 3) { frag.push(data); continue; }
    if (type === 4) { frag.push(data); data = Buffer.concat(frag); frag = []; }
    if (type === 5) data = snappy(data);          // Chromium: kSnappyCompressedFullType
    if (type !== 1 && type !== 4 && type !== 5) continue;
    if (data.length < 12) continue;
    const seq = Number(data.readBigUInt64LE(0)), cnt = data.readUInt32LE(8); let j = 12;
    for (let n = 0; n < cnt; n++) {
      const t = data[j++]; let kl, vl = 0;
      [kl, j] = varint(data, j); const key = data.subarray(j, j + kl); j += kl;
      let val = null;
      if (t === 1) { [vl, j] = varint(data, j); val = data.subarray(j, j + vl); j += vl; }
      yield [key, seq + n, t, val];
    }
  }
}

// Latest value for `userKey` (Buffer) in a LevelDB folder. Returns { seq, deleted, value } or null.
export function latest(dir, userKey) {
  let best = null;
  const consider = (seq, type, val) => { if (!best || seq > best.seq) best = { seq, deleted: type === 0, value: val }; };
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    try {
      if (/\.(ldb|sst)$/.test(f)) {
        for (const [k, v] of table(p)) {
          if (k.length < 8) continue;
          const uk = k.subarray(0, k.length - 8);
          if (!uk.equals(userKey)) continue;
          const tr = k.readBigUInt64LE(k.length - 8);
          consider(Number(tr >> 8n), Number(tr & 0xffn), v);
        }
      } else if (f.endsWith('.log')) {
        for (const [k, seq, t, v] of log(p)) if (k.equals(userKey)) consider(seq, t, v);
      }
    } catch { /* unreadable/partial file: skip it, try the others */ }
  }
  return best;
}
