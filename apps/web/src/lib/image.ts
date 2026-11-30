export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_DECODED_PIXELS = 25_000_000;
export const DERIVATIVE_LONG_EDGE = 2048;

export type SniffedType = 'image/jpeg' | 'image/png' | 'application/pdf' | 'image/heic' | null;

export class EvidenceFileError extends Error {
  constructor(
    public readonly code: 'unsupported' | 'too_large' | 'unreadable' | 'heic' | 'too_many_pixels',
    message: string,
  ) {
    super(message);
  }
}

/** Identify a file by its magic bytes. The browser-reported MIME type is not trusted. */
export async function sniffType(file: Blob): Promise<SniffedType> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'image/png';
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return 'application/pdf';
  const brand = String.fromCharCode(...head.slice(4, 12));
  if (brand.startsWith('ftypheic') || brand.startsWith('ftypheix') || brand.startsWith('ftypmif1') || brand.startsWith('ftyphevc')) {
    return 'image/heic';
  }
  return null;
}

export async function sha256Blob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Derivative {
  blob: Blob;
  width: number;
  height: number;
  dhash: string;
}

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Decode with EXIF orientation applied, optionally rotate and crop, scale to the inference size and re-encode.
 * Re-encoding through a canvas drops EXIF and GPS metadata from the derivative. The original blob is never modified.
 */
export async function makeDerivative(source: Blob, rotation: 0 | 90 | 180 | 270 = 0, crop?: CropRect | null): Promise<Derivative> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch {
    throw new EvidenceFileError('unreadable', 'This file cannot be read. Choose a clear JPEG or PNG image, or convert it first.');
  }
  try {
    if (bitmap.width * bitmap.height > MAX_DECODED_PIXELS) {
      throw new EvidenceFileError('too_many_pixels', 'This image is larger than 25 megapixels. Choose a smaller image.');
    }
    const region = crop ?? { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
    const rotated = rotation === 90 || rotation === 270;
    const longEdge = Math.max(region.width, region.height);
    const scale = Math.min(1, DERIVATIVE_LONG_EDGE / longEdge);
    const outW = Math.max(1, Math.round((rotated ? region.height : region.width) * scale));
    const outH = Math.max(1, Math.round((rotated ? region.width : region.height) * scale));
    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new EvidenceFileError('unreadable', 'This device could not prepare the image.');
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    const drawW = region.width * scale;
    const drawH = region.height * scale;
    ctx.drawImage(bitmap, region.x, region.y, region.width, region.height, -drawW / 2, -drawH / 2, drawW, drawH);
    let blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    if (blob.size > 2 * 1024 * 1024) blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.78 });
    return { blob, width: outW, height: outH, dhash: await differenceHash(canvas) };
  } finally {
    bitmap.close();
  }
}

/** 64-bit difference hash used only to suggest near-duplicates for human review. */
async function differenceHash(source: OffscreenCanvas): Promise<string> {
  const canvas = new OffscreenCanvas(9, 8);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, 9, 8);
  const { data } = ctx.getImageData(0, 0, 9, 8);
  const gray = (x: number, y: number): number => {
    const i = (y * 9 + x) * 4;
    return 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
  };
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += gray(x, y) > gray(x + 1, y) ? '1' : '0';
  let hex = '';
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
