export const CHUNK = 200000, MAX_CHUNKS = 5, MARK = '\u0000img';
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** RGBA pixels to 1-bit black and white (ordered dither), row by row, in place. */
export function toMono(px, width) {
  for (let i = 0; i < px.length; i += 4) {
    const x = (i / 4) % width, y = Math.floor(i / 4 / width);
    const a = px[i + 3] / 255, grey = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) * a + 255 * (1 - a);
    px[i] = px[i + 1] = px[i + 2] = grey > (bayer[(y % 4) * 4 + (x % 4)] + 0.5) * 16 ? 255 : 0;
    px[i + 3] = 255;
  }
  return px;
}
const gcm = (iv, id) => ({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) });
/** One fresh key per image; key and iv travel inside the sealed message. */
export async function lockImage(bytes, id) {
  const key = crypto.getRandomValues(new Uint8Array(32)), iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt(gcm(iv, id), k, bytes));
  const parts = [];
  for (let i = 0; i < ct.length; i += CHUNK) parts.push(ct.slice(i, i + CHUNK));
  if (parts.length > MAX_CHUNKS) throw new Error('Image too large');
  return { parts, info: { key: [...key], iv: [...iv], n: parts.length } };
}
export async function unlockImage(parts, info, id) {
  if (parts.length !== info.n) throw new Error('Missing chunk');
  const ct = new Uint8Array(await new Blob(parts).arrayBuffer());
  const k = await crypto.subtle.importKey('raw', new Uint8Array(info.key), 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt(gcm(new Uint8Array(info.iv), id), k, ct));
}
