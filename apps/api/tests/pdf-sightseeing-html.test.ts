import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  htmlToLines,
  htmlToRichTextLines,
  renderQuotationPdf,
} from '../src/modules/quotations/pdf.service.js';
import { renderStylishQuotationPdf } from '../src/modules/quotations/stylish-pdf.service.js';

/**
 * Sightseeing HTML rendering regression.
 * Screenshots showed `<p>`, `<strong>`, `<br/>`, `<span>` leaking into both
 * PDFs while the public weblink rendered correctly. Both PDFKit paths share
 * `htmlToRichTextLines`, which previously tokenised raw HTML before decoding
 * entities, so escaped markup (`&lt;p&gt;`) rendered as literal tags.
 */

const MADAME_TUSSAUDS =
  '<p><br /></p><p><strong>Madame Tussauds Wax Museum:</strong> Walk the red carpet and pose with over 80 lifelike wax figures.</p><p><br /></p><p><strong>Images of Singapore:</strong> An immersive journey.</p>';
const SENTOSA =
  '<p><strong>Sentosa Island</strong> is Singapore\u2019s vibrant resort island.</p><p><strong>Attractions Covered:</strong> \u2022 <strong>Singapore Cable Car - One Way</strong> \u2022 <strong>Wings of Time</strong></p>';
const MANDAI =
  '<p><span>Explore six exciting wildlife attractions in Singapore: Singapore Zoo, River Wonders &amp; Bird Paradise.</span></p>';

function pdfText(buffer: Buffer): string {
  return execFileSync('pdftotext', ['-layout', '-', '-'], {
    input: buffer,
    maxBuffer: 16 * 1024 * 1024,
  }).toString('utf8');
}

const flat = (html: string | null | undefined) =>
  htmlToRichTextLines(html)
    .map((line) => line.map((r) => r.text).join(''))
    .join('\n');

describe('sightseeing HTML to PDF rich text', () => {
  it('Case 1 — Madame Tussauds: paragraphs, bold, multiple line breaks', () => {
    const text = flat(MADAME_TUSSAUDS);
    expect(text).toContain('Madame Tussauds Wax Museum:');
    expect(text).toContain('Walk the red carpet');
    expect(text).toContain('Images of Singapore:');
    expect(text).not.toMatch(/<\/?(p|strong|br|span)[\s>/]/i);
    expect(text).not.toContain('&lt;');
    const lines = htmlToRichTextLines(MADAME_TUSSAUDS);
    expect(lines.flat().some((r) => r.bold && r.text.includes('Madame Tussauds'))).toBe(true);
  });

  it('Case 2 — Sentosa: multiple paragraphs and bold headings', () => {
    const text = flat(SENTOSA);
    expect(text).toContain('Sentosa Island');
    expect(text).toContain('Attractions Covered:');
    expect(text).toContain('Singapore Cable Car - One Way');
    expect(text).not.toMatch(/<\/?(p|strong|br|span)[\s>/]/i);
  });

  it('Case 3 — Mandai: span, paragraph structure and entity handling', () => {
    const text = flat(MANDAI);
    expect(text).toContain('Explore six exciting wildlife attractions');
    expect(text).toContain('River Wonders & Bird Paradise');
    expect(text).not.toContain('&amp;');
    expect(text).not.toMatch(/<\/?(p|span)[\s>/]/i);
  });

  it('renders escaped HTML without leaking tags', () => {
    const escaped = '&lt;p&gt;&lt;strong&gt;Madame Tussauds&lt;/strong&gt; Walk&lt;/p&gt;';
    const text = flat(escaped);
    expect(text).toContain('Madame Tussauds');
    expect(text).not.toContain('<p>');
    expect(text).not.toContain('&lt;');
  });

  it('handles empty paragraphs, br, unicode, entities, lists, links and unsafe markup', () => {
    expect(flat('<p><br /></p><p></p><p> </p>')).toBe('');
    expect(flat('<p>Line one<br/>Line two<br />Line three</p>')).toContain('Line one');
    expect(flat('<p>Line one<br/>Line two</p>')).toContain('Line two');
    const unicode = flat('<p>Singapore\u2019s caf\u00e9 \u2014 na\u00efve \u20b9</p>');
    expect(unicode).toContain('Singapore\u2019s');
    expect(unicode).toContain('\u20b9');
    expect(flat('<p>Fish &amp; Chips &nbsp; test &quot;quoted&quot;</p>')).toContain('Fish & Chips');
    const bullets = htmlToLines('<ul><li><p>First</p></li><li><p>Second</p></li></ul>');
    expect(bullets).toEqual(['\u2022 First', '\u2022 Second']);
    const numbered = htmlToLines('<ol><li>One</li><li>Two</li></ol>');
    expect(numbered).toEqual(['1. One', '2. Two']);
    expect(flat('<p>See <a href="https://example.com">Example</a> now</p>')).toContain('Example');
    expect(flat('<p>See <a href="https://example.com">Example</a> now</p>')).not.toContain('<a');
    expect(flat('<p>Hello</p><script>alert(1)</script><p>World</p>')).not.toContain('alert');
    expect(flat('<p>Hello</p><script>alert(1)</script><p>World</p>')).toContain('Hello');
    expect(flat('<style>.x{color:red}</style><p>Visible</p>')).toBe('Visible');
    expect(flat('<!-- hidden --><p>Shown</p>')).toBe('Shown');
    expect(flat('<p onclick="evil()">Click</p>')).toBe('Click');
  });

  it('supports long descriptions without leaking markup', () => {
    const long = `<p><strong>Overview:</strong> ${'Beautiful island with beaches. '.repeat(40)}</p><ul>${Array.from(
      { length: 10 },
      (_, i) => `<li><p>Highlight ${i + 1}</p></li>`,
    ).join('')}</ul>`;
    const text = flat(long);
    expect(text).toContain('Overview:');
    expect(text).toContain('Highlight 10');
    expect(text).not.toMatch(/<\/?(p|strong|ul|li)[\s>/]/i);
  });
});

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const baseCompany = {
  name: 'Alpha Travel',
  email: '',
  phone: '',
  website: '',
  address: '',
  primaryColor: '#2563eb',
  operatingSinceYear: 2015,
  tripsSold: 100,
  tan: '',
  taxRegistrationNumber: '',
  logo: null,
};

const baseQuotation = {
  quotationNumber: 'QT-HTML-0001',
  customerName: 'HTML Check',
  customerEmail: null,
  customerPhone: '+91 90000 00000',
  destinationSummary: 'Singapore',
  travelStartDate: null,
  travelEndDate: null,
  adults: 2,
  childrenWithBed: 0,
  childrenWithoutBed: 0,
  infants: 0,
  rooms: 1,
  validUntil: null,
};

const baseVersion = {
  versionNumber: 1,
  title: 'Singapore HTML Check',
  introduction: null,
  currency: 'INR',
  finalAmount: '100',
  notes: null,
  perAdultPrice: '50',
  perChildWithBedPrice: '0',
  perChildWithoutBedPrice: '0',
  perInfantPrice: '0',
  taxNote: null,
  initialPaymentAmount: '0',
  paymentLink: null,
  inclusionsHtml: null,
  exclusionsHtml: null,
  paymentPolicies: null,
  cancellationPolicies: null,
  bookingTerms: null,
  includeVisa: false,
  visaSectionTitle: null,
  visaAmount: '0',
  visaDestination: null,
  visaType: null,
  visaServiceCharge: '0',
  visaGstPercent: '0',
  visaVfsCharge: '0',
  flightDetails: null,
  hotels: [],
  itinerary: [],
  services: [],
  inclusions: [],
  exclusions: [],
  terms: [],
};

const htmlDays = {
  include: true,
  days: [
    {
      dayNumber: 9,
      title: 'DAY 9 | Madame Tussauds (4 IN 1)',
      city: 'Singapore',
      activities: [{ name: 'Madame Tussauds (4 IN 1)', description: MADAME_TUSSAUDS }],
    },
    {
      dayNumber: 11,
      title: 'Sentosa Island - Cable Car + Oceanarium',
      city: 'Sentosa Island',
      activities: [{ name: 'Sentosa', description: SENTOSA }],
    },
    {
      dayNumber: 12,
      title: 'Mandai Wildlife Reserve - 6-in-1',
      city: 'Singapore',
      activities: [{ name: 'Mandai', description: MANDAI }],
    },
  ],
};

describe('sightseeing HTML in both PDFs', () => {
  it('classic PDF renders formatted descriptions without raw tags', async () => {
    const pdf = await renderQuotationPdf({
      company: baseCompany,
      consultant: { name: 'Only Name', phone: null, email: null },
      quotation: baseQuotation,
      version: { ...baseVersion, sightseeingDetails: htmlDays },
      images: { cover: PNG_1PX },
    });
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const text = pdfText(pdf);
    for (const tag of ['<p>', '</p>', '<strong>', '</strong>', '<br', '<span', '&lt;p']) {
      expect(text).not.toContain(tag);
    }
    expect(text).toContain('Madame Tussauds Wax Museum:');
    expect(text).toContain('Walk the red carpet');
    expect(text).toContain('Sentosa Island');
    expect(text).toContain('Explore six exciting wildlife attractions');
  }, 60000);

  it('stylish PDF renders formatted descriptions without raw tags', async () => {
    const pdf = await renderStylishQuotationPdf({
      company: baseCompany,
      consultant: { name: 'Only Name', phone: null, email: null },
      quotation: baseQuotation,
      version: { ...baseVersion, sightseeingDetails: htmlDays },
      images: { cover: PNG_1PX },
    });
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const text = pdfText(pdf);
    for (const tag of ['<p>', '</p>', '<strong>', '</strong>', '<br', '<span', '&lt;p']) {
      expect(text).not.toContain(tag);
    }
    expect(text).toContain('Madame Tussauds Wax Museum:');
    expect(text).toContain('Sentosa Island');
    expect(text).toContain('Explore six exciting wildlife attractions');
  }, 60000);
});
