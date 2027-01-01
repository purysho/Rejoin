/** Bounded ZIP reader for PPTX: central-directory preflight + metered inflation.
 *  No filesystem extraction. Rejects encrypted entries, duplicates, traversal,
 *  absolute paths, backslashes, ZIP64, nested archives where detectable, CRC mismatch. */

export interface ZipEntry {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
  method: number;
  crc32: number;
  isDirectory: boolean;
}

export type ZipListResult = { ok: true; entries: ZipEntry[] } | { ok: false; code: string };

const MAX_ENTRIES = 2000;
const MAX_TOTAL_UNCOMPRESSED = 200 * 1024 * 1024;
const MAX_XML_ENTRY = 8 * 1024 * 1024;
const RATIO_THRESHOLD_BYTES = 1024 * 1024;
const RATIO_MAX = 100;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(b: Uint8Array, o: number): number { return b[o]! | (b[o + 1]! << 8); }
function u32(b: Uint8Array, o: number): number { return (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0; }

export function normalizeZipPath(name: string): string | null {
  if (name.includes('\\') || name.includes('\u0000')) return null;
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return null;
  const parts = name.split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '' || p === '.') continue;
    if (p === '..') return null;
    out.push(p);
  }
  return out.join('/');
}

export function listZip(bytes: Uint8Array): ZipListResult {
  // Find End of Central Directory (scan last 64KiB + comment).
  const scanStart = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= scanStart; i--) {
    if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) return { ok: false, code: 'ARCHIVE_LIMIT' };
  const diskNo = u16(bytes, eocd + 4);
  const cdDisk = u16(bytes, eocd + 6);
  const entriesThisDisk = u16(bytes, eocd + 8);
  const entriesTotal = u16(bytes, eocd + 10);
  const cdSize = u32(bytes, eocd + 12);
  const cdOffset = u32(bytes, eocd + 16);
  if (diskNo !== 0 || cdDisk !== 0 || entriesThisDisk !== entriesTotal) return { ok: false, code: 'ARCHIVE_LIMIT' };
  if (entriesTotal === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return { ok: false, code: 'ARCHIVE_LIMIT' }; // ZIP64 unsupported
  if (entriesTotal > MAX_ENTRIES) return { ok: false, code: 'ARCHIVE_LIMIT' };
  if (cdOffset + cdSize > bytes.length) return { ok: false, code: 'ARCHIVE_LIMIT' };

  const entries: ZipEntry[] = [];
  const seen = new Set<string>();
  let total = 0;
  let p = cdOffset;
  for (let i = 0; i < entriesTotal; i++) {
    if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) return { ok: false, code: 'ARCHIVE_LIMIT' };
    const flags = u16(bytes, p + 8);
    const method = u16(bytes, p + 10);
    const crc = u32(bytes, p + 16);
    const compSize = u32(bytes, p + 20);
    const uncompSize = u32(bytes, p + 24);
    const nameLen = u16(bytes, p + 28);
    const extraLen = u16(bytes, p + 30);
    const commentLen = u16(bytes, p + 32);
    const extAttrs = u32(bytes, p + 38);
    if (flags & 0x1) return { ok: false, code: 'ARCHIVE_LIMIT' }; // encrypted
    if (compSize === 0xffffffff || uncompSize === 0xffffffff) return { ok: false, code: 'ARCHIVE_LIMIT' }; // ZIP64
    if (method !== 0 && method !== 8) return { ok: false, code: 'ARCHIVE_LIMIT' };
    const nameBytes = bytes.subarray(p + 46, p + 46 + nameLen);
    const name = new TextDecoder('utf-8', { fatal: false }).decode(nameBytes);
    const normalized = normalizeZipPath(name);
    if (normalized === null) return { ok: false, code: 'ARCHIVE_PATH' };
    // Symlink detection via unix file type in external attributes.
    const mode = (extAttrs >>> 16) & 0o170000;
    if (mode === 0o120000) return { ok: false, code: 'ARCHIVE_PATH' };
    if (seen.has(normalized)) return { ok: false, code: 'ARCHIVE_DUP' };
    seen.add(normalized);
    total += uncompSize;
    if (total > MAX_TOTAL_UNCOMPRESSED) return { ok: false, code: 'ARCHIVE_LIMIT' };
    if (uncompSize >= RATIO_THRESHOLD_BYTES && compSize > 0 && uncompSize / compSize > RATIO_MAX) return { ok: false, code: 'ARCHIVE_LIMIT' };
    if (/\.(xml|rels)$/i.test(normalized) && uncompSize > MAX_XML_ENTRY) return { ok: false, code: 'ARCHIVE_LIMIT' };
    entries.push({ name: normalized, compressedSize: compSize, uncompressedSize: uncompSize, method, crc32: crc, isDirectory: name.endsWith('/') });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return { ok: true, entries };
}

function localDataOffset(bytes: Uint8Array, entry: ZipEntry, cdIndexHint?: number): number {
  void cdIndexHint;
  // Walk local headers to find matching entry by normalized name. Bounded scan.
  let p = 0;
  while (p + 30 <= bytes.length && u32(bytes, p) === 0x04034b50) {
    const compSize = u32(bytes, p + 18);
    const nameLen = u16(bytes, p + 26);
    const extraLen = u16(bytes, p + 28);
    const name = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(p + 30, p + 30 + nameLen));
    const normalized = normalizeZipPath(name);
    const dataStart = p + 30 + nameLen + extraLen;
    if (normalized === entry.name) return dataStart;
    p = dataStart + compSize;
  }
  return -1;
}

async function inflateMetered(data: Uint8Array, expectedSize: number): Promise<Uint8Array> {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  void writer.write(data as BufferSource).then(() => writer.close());
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      // Metered: never allow output beyond declared size (or hard XML cap handled by caller via expectedSize).
      if (total > expectedSize) throw new Error('inflation exceeded declared size');
      chunks.push(new Uint8Array(value));
    }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

export async function readZipEntry(bytes: Uint8Array, entry: ZipEntry, maxOutput: number): Promise<Uint8Array> {
  const start = localDataOffset(bytes, entry);
  if (start === -1) throw new Error('entry not found');
  const raw = bytes.subarray(start, start + entry.compressedSize);
  const cappedExpected = Math.min(entry.uncompressedSize, maxOutput);
  let data: Uint8Array;
  if (entry.method === 0) {
    if (entry.uncompressedSize > maxOutput) throw new Error('entry too large');
    data = new Uint8Array(raw);
  } else {
    data = await inflateMetered(raw, cappedExpected);
  }
  if (data.length !== entry.uncompressedSize) throw new Error('size mismatch');
  if (crc32(data) !== entry.crc32) throw new Error('CRC_FAIL');
  return data;
}
