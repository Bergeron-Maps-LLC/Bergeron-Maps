// White-label emails (2026-12-29): a company that bought white-label shows its own name, logo and
// colors in the emails its people get (sign-in, access, maintenance), in place of Bergeron Maps.
// Every email is first written as ours, then rebranded here, so there is one set of templates.
// Support stays ours (Kegan, 2026-12-29: support is done by Bergeron Maps support), so the help
// section's phone and support@bergeronmaps.com address are left as they are.

import { esc, FONT, serviceHeaders } from './shared.js';
import { readableColor } from '../src/model/brandColors.ts';

const OUR_NAME = 'Bergeron Maps';
const LOGO_BAR =
  /<tr><td style="padding:24px 28px;background:#0b0b0b;">\s*<img src="https:\/\/bergeronmaps\.com\/img\/email\/lockup\.png"[^>]*>\s*<\/td><\/tr>/;
const BUTTON = /<td bgcolor="#0b0b0b" style="background:#0b0b0b;">\s*<a ([^>]*?)color:#ffffff;/g;
const SITE_LINK = /<a href="https:\/\/bergeronmaps\.com" style="color:#777777;">bergeronmaps\.com<\/a>(<br>)?/g;

/**
 * A company's brand for its emails, from a company_branding row (with the company's name), or null.
 * Logos come from the public brand-assets bucket.
 */
export function emailBrand(row, supabaseUrl) {
  if (!row) return null;
  const name = String(row.display_name || row.company_name || '').trim();
  if (!name) return null;
  const base = String(supabaseUrl || '').replace(/\/$/, '');
  const bar = readableColor(row.bar_color || '#0b0b0b');
  const button = readableColor(row.brand_color || row.bar_color || '#0b0b0b');
  return {
    name,
    logoUrl: row.logo_path ? `${base}/storage/v1/object/public/brand-assets/${row.logo_path}` : null,
    bar: bar.color,
    barText: bar.text,
    button: button.color,
    buttonText: button.text,
  };
}

/** A display name safe for an email's From line: no quotes, angle brackets or line breaks. */
const senderName = (name) =>
  name.replace(/["<>\\\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || OUR_NAME;

/**
 * Rebrands one finished email ({subject, html, text, and any other Resend fields}). Without a brand
 * it comes back unchanged. The From name becomes the company's; the address stays ours.
 */
export function brandEmail(message, brand) {
  if (!brand) return message;
  const named = (s) => String(s).split(OUR_NAME).join(brand.name);
  const htmlName = esc(brand.name);
  const logo = brand.logoUrl
    ? `<img src="${esc(brand.logoUrl)}" height="40" alt="${htmlName}" style="display:block;border:0;height:40px;width:auto;max-width:331px;">`
    : `<span style="${FONT}font-size:20px;font-weight:bold;color:${brand.barText};">${htmlName}</span>`;
  const html = String(message.html)
    .replace(LOGO_BAR, `<tr><td style="padding:24px 28px;background:${brand.bar};">${logo}</td></tr>`)
    .replace(
      BUTTON,
      (_, attrs) => `<td bgcolor="${brand.button}" style="background:${brand.button};">\n<a ${attrs}color:${brand.buttonText};`,
    )
    .replace(SITE_LINK, (_, br) => `${htmlName}${br ?? ''}`)
    .split(OUR_NAME)
    .join(htmlName);
  return {
    ...message,
    from: `${senderName(brand.name)} <noreply@bergeronmaps.com>`,
    subject: named(message.subject),
    html,
    text: named(String(message.text ?? '').replace(/\n*bergeronmaps\.com\s*$/, '')),
  };
}

/** Each person's company brand (email_brands, service role), as a Map of user id to brand. Empty on any failure. */
export async function emailBrands(env, send, userIds) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length || !env.SUPABASE_URL || !(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()) return new Map();
  try {
    const res = await send(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/email_brands`, {
      method: 'POST',
      headers: serviceHeaders(env),
      body: JSON.stringify({ p_users: ids }),
      // Supabase gives the whole sign-in hook 5 seconds; a slow lookup falls back to our brand.
      signal: globalThis.AbortSignal?.timeout(1500),
    });
    if (!res.ok) return new Map();
    const rows = await res.json();
    return new Map(rows.map((r) => [r.user_id, emailBrand(r, env.SUPABASE_URL)]).filter(([, b]) => b));
  } catch {
    return new Map();
  }
}
