import { tr } from '../i18n/appText';
import { channels, contrast, inkOnWhite, readableColor, toHex, WHITE } from './brandColors';

export {
  contrast,
  DARK_TEXT,
  inkOnWhite,
  luminance,
  normalizeHex,
  readableColor,
  READABLE,
  textOn,
} from './brandColors';

/**
 * White-label branding: the colors a company picks for the app and its maps, kept readable, and the
 * colors found in its logo for the branding window's swatches and eyedropper. Pure functions, so the
 * window (cloud/BrandingDialog.tsx) only draws and the rules are tested here.
 */

/** What a company saved in its branding window (table company_branding). */
export interface Branding {
  enabled: boolean;
  displayName: string | null;
  logoPath: string | null;
  iconPath: string | null;
  brandColor: string | null;
  barColor: string | null;
  /** The company's own map address (maps.companyname.com), set by our team; null when none. */
  domain: string | null;
  /** True once the address reaches our app (worker/domains.js checks it). */
  domainLive: boolean;
}

/** Lines, washes and the saved tick on the top bar, in its text color (light bar: dark ones). */
function barParts(text: string): Record<string, string> {
  const dark = text !== WHITE;
  return dark
    ? {
        '--chrome-line': 'rgba(15, 23, 42, 0.25)',
        '--chrome-soft': 'rgba(15, 23, 42, 0.06)',
        '--chrome-ok': '#15803d',
        '--chrome-hi-bg': '#111827',
        '--chrome-hi-text': WHITE,
      }
    : {
        '--chrome-line': 'rgba(255, 255, 255, 0.3)',
        '--chrome-soft': 'rgba(255, 255, 255, 0.12)',
        '--chrome-ok': '#c8f2d2',
        '--chrome-hi-bg': WHITE,
        '--chrome-hi-text': '#000000',
      };
}

/** The CSS variables the branded app uses (the same names as styles.css), from the saved colors. */
export function brandVars(b: Pick<Branding, 'brandColor' | 'barColor'>): Record<string, string> {
  const vars: Record<string, string> = {};
  const p = b.brandColor ? readableColor(b.brandColor) : null;
  const bar = b.barColor ? readableColor(b.barColor) : null;
  if (p) {
    const ink = inkOnWhite(p.color);
    Object.assign(vars, {
      '--primary': p.color,
      '--primary-hover': toHex(channels(p.color).map((v) => v * 0.85)),
      // A faint wash of the brand color for the selected side bar item: 12% over white.
      '--primary-soft': toHex(channels(p.color).map((v) => 255 - (255 - v) * 0.12)),
      '--primary-ink': ink,
      '--on-primary': p.text,
      '--focus': ink,
    });
  }
  if (bar)
    Object.assign(vars, {
      '--chrome': bar.color,
      '--chrome-text': bar.text,
      '--chrome-border': bar.color,
      ...barParts(bar.text),
    });
  // The main button on the top bar (Publish): the brand color, unless it would vanish into the bar.
  if (p) {
    const onBar = !bar || contrast(p.color, bar.color) >= 1.5;
    Object.assign(
      vars,
      onBar
        ? { '--chrome-btn': p.color, '--chrome-btn-text': p.text }
        : { '--chrome-btn': bar!.text, '--chrome-btn-text': bar!.color },
    );
  }
  return vars;
}

/** The color of one pixel in RGBA image data (as a canvas gives it), or null where it is see-through. */
export function pixelHex(data: ArrayLike<number>, width: number, x: number, y: number): string | null {
  const i = (Math.floor(y) * width + Math.floor(x)) * 4;
  if (i < 0 || i + 3 >= data.length || data[i + 3] < 128) return null;
  return toHex([data[i], data[i + 1], data[i + 2]]);
}

/**
 * The main colors of a logo, most used first, for one-click swatches. Pixels are grouped into
 * buckets of similar color; see-through pixels and the near-white background most logos sit on are
 * skipped, and colors too close to one already picked are dropped so the swatches differ.
 */
export function logoPalette(data: ArrayLike<number>, max = 5): string[] {
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < data.length; i += 4) {
    const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    if (a < 128 || (r > 240 && g > 240 && b > 240)) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const c = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    c.n++;
    c.r += r;
    c.g += g;
    c.b += b;
    counts.set(key, c);
  }
  const ranked = [...counts.values()].sort((x, y) => y.n - x.n).map((c) => [c.r / c.n, c.g / c.n, c.b / c.n]);
  const picked: number[][] = [];
  for (const rgb of ranked) {
    if (picked.length >= max) break;
    if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 48)) picked.push(rgb);
  }
  return picked.map(toHex);
}

/** Logos and icons the branding window accepts: no SVG, which can carry scripts. */
export const BRAND_FILE_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
export const BRAND_FILE_MAX = 2 * 1024 * 1024;

/** Why a chosen file can't be a logo or icon, or null when it can. */
export function brandFileProblem(file: { type: string; size: number }): string | null {
  if (!BRAND_FILE_TYPES[file.type]) return tr('Choose a PNG, JPG or WebP picture.');
  if (file.size > BRAND_FILE_MAX) return tr('That picture is over 2 MB. Save a smaller copy and try again.');
  return null;
}

/**
 * A white-label company's brand as the app shows it in place of Bergeron Maps: the name it saved
 * (or the company's own name), and the addresses of its logo and icon. Null when the company has
 * no white-label, so Bergeron Maps shows.
 */
export interface ShownBrand {
  name: string;
  logoUrl: string | null;
  iconUrl: string | null;
}

export function shownBrand(
  b: Branding,
  companyName: string,
  fileUrl: (path: string | null) => string | null,
): ShownBrand | null {
  if (!b.enabled) return null;
  return {
    name: b.displayName?.trim() || companyName.trim() || tr('Your company'),
    logoUrl: fileUrl(b.logoPath),
    iconUrl: fileUrl(b.iconPath),
  };
}

/**
 * Our own addresses (and test copies). Any other host serving the app is a white-label company's own
 * map address, maps.companyname.com (worker/shared.js isCustomerHost says the same for the Worker).
 */
export const isOurHost = (host: string) =>
  /^((www\.)?bergeronmaps\.com|localhost|127\.0\.0\.1)$|\.workers\.dev$/i.test(host);
