import zlib from 'node:zlib';
const crc = (b) => zlib.crc32 ? zlib.crc32(b) : (() => { let c, t = [], r = 0xffffffff; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; })();
// Gerador de ZIP minimo para fixtures; permite forjar campos (modo, flags, tamanho declarado).
export function zip(files) {
  const loc = []; const cd = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name); const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data ?? ''); const comp = f.store ? data : zlib.deflateRawSync(data); const method = f.store ? 0 : 8;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(f.flags ?? 0, 6); h.writeUInt16LE(method, 8); h.writeUInt32LE(crc(data), 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(((f.symlink ? 3 : 0) << 8) | 20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(f.flags ?? 0, 8); c.writeUInt16LE(method, 10); c.writeUInt32LE(crc(data), 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(f.fakeUsize ?? data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(f.symlink ? (0o120777 << 16) >>> 0 : 0, 38); c.writeUInt32LE(off, 42);
    loc.push(h, name, comp); cd.push(c, name); off += 30 + name.length + comp.length;
  }
  const cdb = Buffer.concat(cd); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cdb.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...loc, cdb, e]);
}
const shopify = (extra = []) => zip([{ name: 'layout/theme.liquid', data: '<html>{{ content_for_layout }}</html>' }, { name: 'sections/header.liquid', data: '<header></header>' }, { name: 'LICENSE', data: 'MIT License\n\nCopyright (c) 2024 Autor' }, ...extra]);
const codes = (r) => r.findings.map((f) => f.code);
