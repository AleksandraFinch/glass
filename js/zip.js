/* Glass Archive — dependency-free ZIP writer (STORE only). Classic 32-bit ZIP. */
(function () {
  'use strict';

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // DOS date/time; ZIP epoch is 1980, so clamp anything earlier.
  function dosStamp(d) {
    const y = Math.max(1980, d.getFullYear());
    return {
      time: ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF,
      date: (((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF,
    };
  }

  const utf8 = (s) => new TextEncoder().encode(s);

  async function toBytes(data) {
    if (typeof data === 'string') return utf8(data);
    if (data instanceof Uint8Array) return data;
    if (typeof Blob !== 'undefined' && data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    throw new Error('GZip: unsupported entry data');
  }

  const FLAG_UTF8 = 0x0800;

  // entries: [{name, data: Blob|Uint8Array|string, date?: Date}] -> Promise<Blob>
  async function build(entries) {
    const parts = [];       // Uint8Array chunks, in file order
    const central = [];      // central-directory records, built as we go
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = utf8(entry.name);
      const dataBytes = await toBytes(entry.data);
      const crc = crc32(dataBytes);
      const { time, date } = dosStamp(entry.date instanceof Date ? entry.date : new Date());

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);   // local file header signature
      lv.setUint16(4, 20, true);           // version needed
      lv.setUint16(6, FLAG_UTF8, true);    // general purpose flag (bit 11: UTF-8)
      lv.setUint16(8, 0, true);            // method: STORE
      lv.setUint16(10, time, true);
      lv.setUint16(12, date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, dataBytes.length, true); // compressed size
      lv.setUint32(22, dataBytes.length, true); // uncompressed size
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);           // extra field length
      local.set(nameBytes, 30);

      parts.push(local, dataBytes);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);   // central directory signature
      cv.setUint16(4, 20, true);           // version made by
      cv.setUint16(6, 20, true);           // version needed
      cv.setUint16(8, FLAG_UTF8, true);
      cv.setUint16(10, 0, true);           // method: STORE
      cv.setUint16(12, time, true);
      cv.setUint16(14, date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, dataBytes.length, true);
      cv.setUint32(24, dataBytes.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);           // extra field length
      cv.setUint16(32, 0, true);           // file comment length
      cv.setUint16(34, 0, true);           // disk number start
      cv.setUint16(36, 0, true);           // internal attributes
      cv.setUint32(38, 0, true);           // external attributes
      cv.setUint32(42, offset, true);      // offset of local header
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + dataBytes.length;
    }

    const cdStart = offset;
    let cdSize = 0;
    for (const cd of central) { parts.push(cd); cdSize += cd.length; }

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);     // end of central directory signature
    ev.setUint16(4, 0, true);              // disk number
    ev.setUint16(6, 0, true);              // disk with central directory
    ev.setUint16(8, central.length, true); // entries on this disk
    ev.setUint16(10, central.length, true);// total entries
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, cdStart, true);
    ev.setUint16(20, 0, true);             // comment length
    parts.push(eocd);

    return new Blob(parts, { type: 'application/zip' });
  }

  // Read a ZIP this module wrote (STORE entries; also inflates deflate for safety).
  // Returns [{ name, bytes: Uint8Array }].
  async function read(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const dv = new DataView(buf.buffer);
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a ZIP archive');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const out = [];
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const compSize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const localOff = dv.getUint32(p + 42, true);
      const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      let bytes = buf.subarray(dataStart, dataStart + compSize);
      if (method === 8) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        bytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else if (method !== 0) {
        throw new Error('Unsupported compression method ' + method);
      }
      out.push({ name, bytes });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  window.GZip = { build, read };
})();
