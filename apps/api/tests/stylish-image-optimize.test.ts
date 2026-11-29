import sharp from 'sharp';
import { optimizeStylishPdfImage } from '../src/services/pdf/stylish-image-optimize.js';

async function solid(w: number, h: number, alpha: boolean, fmt: 'png' | 'webp' | 'jpeg' = 'png') {
  const background = alpha
    ? { r: 10, g: 120, b: 200, alpha: 0.5 }
    : { r: 200, g: 100, b: 50 };
  const pipeline = sharp({
    create: { width: w, height: h, channels: alpha ? 4 : 3, background },
  });
  if (fmt === 'webp') return pipeline.webp().toBuffer();
  if (fmt === 'jpeg') return pipeline.jpeg().toBuffer();
  return pipeline.png().toBuffer();
}

describe('optimizeStylishPdfImage (Stylish PDF only)', () => {
  it('passes small opaque PNGs through byte-identical (icons stay sharp)', async () => {
    const small = await solid(100, 80, false);
    expect(await optimizeStylishPdfImage(small, 500)).toEqual(small);
  });

  it('passes small opaque JPEGs through byte-identical (no recompress)', async () => {
    const small = await solid(100, 80, false, 'jpeg');
    expect(await optimizeStylishPdfImage(small, 500)).toEqual(small);
  });

  it('never upscales smaller images', async () => {
    const small = await solid(120, 90, false);
    expect(await optimizeStylishPdfImage(small, 2000)).toEqual(small);
  });

  it('resizes large opaque photos and encodes them as JPEG', async () => {
    const big = await solid(2000, 1500, false);
    const out = await optimizeStylishPdfImage(big, 500);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.hasAlpha).not.toBe(true);
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(500);
    // Aspect preserved (4:3).
    expect((meta.width ?? 0) / (meta.height ?? 1)).toBeCloseTo(4 / 3, 2);
    expect(out.length).toBeLessThan(big.length);
  });

  it('keeps transparency as PNG when resizing alpha images', async () => {
    const big = await solid(2000, 1500, true);
    const out = await optimizeStylishPdfImage(big, 500);
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe('png');
    expect(meta.hasAlpha).toBe(true);
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(500);
  });

  it('converts WebP (which PDFKit cannot embed) to a supported format', async () => {
    const webp = await solid(100, 80, false, 'webp');
    const out = await optimizeStylishPdfImage(webp, 500);
    const meta = await sharp(out).metadata();
    expect(meta.format === 'jpeg' || meta.format === 'png').toBe(true);
  });

  it('preserves portrait orientation for non-WebP inputs', async () => {
    const portrait = await solid(800, 1600, false);
    const meta = await sharp(await optimizeStylishPdfImage(portrait, 500)).metadata();
    expect(meta.height ?? 0).toBeGreaterThan(meta.width ?? 0);
  });

  it('returns unreadable input unchanged so fallbacks keep working', async () => {
    const garbage = Buffer.from('not an image at all');
    expect(await optimizeStylishPdfImage(garbage, 500)).toBe(garbage);
    expect(await optimizeStylishPdfImage(Buffer.alloc(0), 500)).toEqual(Buffer.alloc(0));
  });
});
