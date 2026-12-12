// Byte helpers shared by the remote link: base64url, UTF-8 and bounded (de)compression.

export const utf8 = new TextEncoder();
export const fromUtf8 = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

/** A short random id in base64url, for link instances and devices. */
export const randomId = (bytes = 9) => toBase64Url(randomBytes(bytes));

export function concat(parts: Uint8Array[]): Uint8Array {
  let size = 0;
  for (const p of parts) size += p.length;
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Run bytes through a (de)compression stream, giving up once the output passes `max` bytes. */
async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream, max = Infinity): Promise<Uint8Array> {
  const writer = stream.writable.getWriter();
  // a bad stream rejects on both ends; the reader below is the one that reports it
  writer.write(bytes as unknown as BufferSource).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(value);
  }
  return concat(chunks);
}

export const deflate = (bytes: Uint8Array) => pipe(bytes, new CompressionStream("deflate-raw"));
export const inflate = (bytes: Uint8Array, max: number) => pipe(bytes, new DecompressionStream("deflate-raw"), max);

/** Float32 array to base64url (little-endian, as every browser lays it out). */
export const floatsToText = (f: Float32Array) => toBase64Url(new Uint8Array(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength)));

export function textToFloats(s: string, max: number): Float32Array | null {
  try {
    const b = fromBase64Url(s);
    if (b.length % 4 !== 0 || b.length > max * 4) return null;
    return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
  } catch {
    return null;
  }
}
