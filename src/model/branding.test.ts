import { describe, expect, it } from 'vitest';
import {
  isOurHost,
  brandFileProblem,
  brandVars,
  contrast,
  DARK_TEXT,
  logoPalette,
  normalizeHex,
  pixelHex,
  READABLE,
  readableColor,
  textOn,
  shownBrand,
  inkOnWhite,
} from './branding';

const rgba = (...px: number[][]) => px.flatMap((p) => (p.length === 3 ? [...p, 255] : p));

describe('normalizeHex', () => {
  it('accepts the ways people type a hex code', () => {
    expect(normalizeHex('#1D4ED8')).toBe('#1d4ed8');
    expect(normalizeHex(' 1d4ed8 ')).toBe('#1d4ed8');
    expect(normalizeHex('#14b')).toBe('#1144bb');
  });
  it('refuses anything else', () => {
    for (const bad of ['', 'blue', '#12345', '#gggggg', '#1234567']) expect(normalizeHex(bad)).toBeNull();
  });
});

describe('readable colors', () => {
  it('measures contrast like WCAG', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 0);
    expect(contrast('#1d4ed8', '#ffffff')).toBeGreaterThan(READABLE);
  });

  it('puts white text on dark colors and dark text on light ones', () => {
    expect(textOn('#134e4a')).toBe('#ffffff');
    expect(textOn('#fde68a')).toBe(DARK_TEXT);
  });

  it('keeps a color that already reads well', () => {
    expect(readableColor('#0f766e')).toEqual({ color: '#0f766e', text: '#ffffff', adjusted: false });
  });

  it('darkens a middle color until white text passes, and says so', () => {
    const r = readableColor('#7a7a7a');
    expect(r.adjusted).toBe(true);
    expect(r.text).toBe('#ffffff');
    expect(contrast(r.color, r.text)).toBeGreaterThanOrEqual(READABLE);
  });

  it('makes the app variables from the saved colors, with readable text on each', () => {
    const v = brandVars({ brandColor: '#0f766e', barColor: '#fde68a' });
    expect(v['--primary']).toBe('#0f766e');
    expect(v['--on-primary']).toBe('#ffffff');
    expect(v['--chrome']).toBe('#fde68a');
    expect(v['--chrome-text']).toBe(DARK_TEXT);
    expect(brandVars({ brandColor: null, barColor: null })).toEqual({});
  });

  it('gives a light brand color a darker ink for text on white, and keeps it on buttons', () => {
    expect(inkOnWhite('#0f766e')).toBe('#0f766e');
    const amber = brandVars({ brandColor: '#f59e0b', barColor: null });
    expect(amber['--primary']).toBe('#f59e0b');
    expect(amber['--on-primary']).toBe(DARK_TEXT);
    expect(contrast(amber['--primary-ink'], '#ffffff')).toBeGreaterThanOrEqual(READABLE);
  });

  it('draws lines and washes on a light top bar in dark, and keeps the bar button visible', () => {
    const v = brandVars({ brandColor: '#0f766e', barColor: '#ffffff' });
    expect(v['--chrome-line']).toMatch(/^rgba\(15, 23, 42/);
    expect(v['--chrome-btn']).toBe('#0f766e');
    const same = brandVars({ brandColor: '#134e4a', barColor: '#134e4a' });
    expect(same['--chrome-btn']).toBe('#ffffff');
    expect(same['--chrome-btn-text']).toBe('#134e4a');
  });
});

describe('logo colors', () => {
  it('reads one pixel, and nothing where the logo is see-through', () => {
    const data = rgba([15, 118, 110], [0, 0, 0, 0]);
    expect(pixelHex(data, 2, 0, 0)).toBe('#0f766e');
    expect(pixelHex(data, 2, 1, 0)).toBeNull();
    expect(pixelHex(data, 2, 5, 5)).toBeNull();
  });

  it('lists the main colors, most used first, skipping the white background and near-duplicates', () => {
    const teal = [15, 118, 110];
    const amber = [245, 158, 11];
    const data = rgba(
      ...Array(10).fill(teal),
      [16, 119, 111], // the same teal, a hair off: not a second swatch
      ...Array(4).fill(amber),
      ...Array(20).fill([255, 255, 255]),
      ...Array(5).fill([0, 0, 0, 0]),
    );
    expect(logoPalette(data)).toEqual(['#0f766e', '#f59e0b']);
  });
});

describe('logo files', () => {
  it('takes PNG, JPG and WebP up to 2 MB, never SVG', () => {
    expect(brandFileProblem({ type: 'image/png', size: 1000 })).toBeNull();
    expect(brandFileProblem({ type: 'image/svg+xml', size: 1000 })).toMatch(/PNG, JPG or WebP/);
    expect(brandFileProblem({ type: 'image/webp', size: 3 * 1024 * 1024 })).toMatch(/2 MB/);
  });
});

describe('shown brand', () => {
  const url = (p: string | null) => (p ? `https://files/${p}` : null);
  const on = {
    enabled: true,
    displayName: null,
    logoPath: null,
    iconPath: null,
    brandColor: null,
    barColor: null,
    domain: null,
    domainLive: false,
  };

  it('is null without white-label, so Bergeron Maps shows', () => {
    expect(shownBrand({ ...on, enabled: false, displayName: 'Company' }, 'Company', url)).toBeNull();
  });

  it('uses the saved name, else the company name, and the stored files', () => {
    expect(shownBrand({ ...on, displayName: ' Site Name ', logoPath: 'c/logo.png' }, 'Company', url)).toEqual({
      name: 'Site Name',
      logoUrl: 'https://files/c/logo.png',
      iconUrl: null,
    });
    expect(shownBrand(on, 'Company', url)?.name).toBe('Company');
  });
});

describe('isOurHost', () => {
  it('knows our addresses from a company’s own map address', () => {
    for (const h of ['bergeronmaps.com', 'www.bergeronmaps.com', 'localhost', 'pr-3-bergeron-maps.x.workers.dev'])
      expect(isOurHost(h)).toBe(true);
    for (const h of ['maps.companyname.com', 'bergeronmaps.com.evil.example']) expect(isOurHost(h)).toBe(false);
  });
});
