import { describe, expect, it } from 'vitest';
import {
  THANK_YOU_DISC_RADIUS,
  THANK_YOU_GLYPH_MIN_PADDING,
  thankYouContactIconExtent,
} from './stylish-pdf.service.js';

describe('Thank You contact icons stay complete and padded inside their discs', () => {
  it('keeps the gold disc size unchanged', () => {
    expect(THANK_YOU_DISC_RADIUS).toBe(15);
  });

  it('keeps the phone handset fully inside the disc with padding', () => {
    const extent = thankYouContactIconExtent('phone');
    expect(extent).toBeLessThanOrEqual(THANK_YOU_DISC_RADIUS - THANK_YOU_GLYPH_MIN_PADDING);
    // Material glyph spans 1.25x the disc radius, centred: both ends visible.
    expect(extent).toBeCloseTo(9.375, 5);
  });

  it('keeps the WhatsApp bubble, tail and handset fully inside the disc', () => {
    const extent = thankYouContactIconExtent('message');
    expect(extent).toBeLessThanOrEqual(THANK_YOU_DISC_RADIUS - THANK_YOU_GLYPH_MIN_PADDING);
    expect(extent).toBeGreaterThan(0);
  });
});
