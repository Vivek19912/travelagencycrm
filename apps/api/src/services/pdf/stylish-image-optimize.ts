import sharp from 'sharp';

/**
 * Stylish-PDF-only image preparation.
 *
 * Full-resolution uploads are far larger than anything the A4 layout can
 * display, and PDFKit embeds PNG photographs as uncompressed RGB streams.
 * This helper downsizes oversized photos and stores photographs as JPEG so
 * the generated PDF stays small — without touching the stored masters,
 * the database, or any other PDF format (Classic/Weblink never call it).
 *
 * Rules (first match wins):
 * - Unreadable input, unknown dimensions or any processing failure returns
 *   the source buffer unchanged, so existing fallbacks keep working.
 * - Images at or below the target size pass through byte-identical, except
 *   WebP (PDFKit cannot embed WebP, so it is converted like the shared
 *   webpToPng helper does, including its orientation handling).
 * - Oversized images are downscaled to fit inside maxEdge (never upscaled,
 *   aspect preserved) and encoded as JPEG quality 82, unless they carry an
 *   alpha channel — transparency is always kept as PNG.
 * Original orientation handling is preserved: only WebP inputs are rotated,
 * exactly like the existing conversion path, so JPEG/PNG render the same
 * pixels as before.
 */
export async function optimizeStylishPdfImage(source: Buffer, maxEdge: number): Promise<Buffer> {
  if (!Buffer.isBuffer(source) || source.length === 0 || !(maxEdge > 0)) return source;
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
  try {
    meta = await sharp(source).metadata();
  } catch {
    return source;
  }
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!(width > 0 && height > 0)) return source;
  const format = meta.format;
  const hasAlpha = meta.hasAlpha === true;
  const needsResize = Math.max(width, height) > maxEdge;
  if (!needsResize && format !== 'webp') return source;
  try {
    let pipeline = sharp(source);
    if (format === 'webp') pipeline = pipeline.rotate();
    if (needsResize) {
      pipeline = pipeline.resize({
        width: maxEdge,
        height: maxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }
    if (hasAlpha) return await pipeline.png({ compressionLevel: 9 }).toBuffer();
    return await pipeline.jpeg({ quality: 82 }).toBuffer();
  } catch {
    return source;
  }
}
