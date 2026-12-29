/**
 * Color rules for white-label branding with no other imports, so the Worker's emails
 * (worker/emailBrand.js) use the same readable colors as the app (model/branding.ts).
 */

/** Dark text used on light colors: the app's own text color. */
export const DARK_TEXT = '#0f172a';
export const WHITE = '#ffffff';
/** WCAG AA for normal text, the bar our accessibility audit holds the app to. */
export const READABLE = 4.5;

/** "#1D4ED8", "1d4ed8" or "#14b" as "#1d4ed8"; null when it isn't a hex color. */
export function normalizeHex(input: string): string | null {
  const s = input.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(s)) return `#${s}`;
  if (/^[0-9a-f]{3}$/.test(s)) return `#${[...s].map((c) => c + c).join('')}`;
  return null;
}

export const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const toHex = (rgb: number[]) =>
  `#${rgb
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/** Relative luminance (WCAG 2.1). */
export function luminance(hex: string): number {
  const [r, g, b] = channels(hex)
    .map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How far apart two colors are for reading (1 to 21). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** White or dark text, whichever reads better on this color. */
export const textOn = (bg: string) => (contrast(bg, WHITE) >= contrast(bg, DARK_TEXT) ? WHITE : DARK_TEXT);

/**
 * The color to use and the text on it. Some middle colors (a mid grey, a bright orange) are hard to
 * read with white and with dark text alike: those are darkened a little at a time until white text
 * passes, and `adjusted` says so, so the window can tell the person.
 */
export function readableColor(hex: string): { color: string; text: string; adjusted: boolean } {
  let color = hex;
  for (let step = 0; step < 40 && contrast(color, textOn(color)) < READABLE; step++)
    color = toHex(channels(color).map((v) => v * 0.94));
  return { color, text: textOn(color), adjusted: color !== hex };
}

/**
 * The brand color as text on white pages (links, selected tabs, focus rings): the color itself when
 * it reads there, otherwise darkened a little at a time until it does. Buttons keep the color.
 */
export function inkOnWhite(hex: string): string {
  let color = hex;
  for (let step = 0; step < 40 && contrast(color, WHITE) < READABLE; step++)
    color = toHex(channels(color).map((v) => v * 0.94));
  return color;
}
