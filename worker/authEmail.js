// POST /api/auth-email: Supabase's Send Email hook. When the hook is on (docs/EMAIL.md, section 6),
// Supabase stops sending sign-in emails itself and asks this route to, so a white-label company's
// people get the email with its name, logo and colors (worker/emailBrand.js). Everyone else gets
// exactly the email Supabase would have sent from supabase/email-templates/, now with the subject
// in their language too.
//
// Sign-in must never fail because of branding: if the brand can't be looked up, ours is used. Only
// a failure to send (or a request that isn't really from Supabase) is answered with an error, which
// Supabase shows on the sign-in screen as the email not being sent.

import { matchLanguage } from '../src/i18n/languages.ts';
import { signInPage } from '../src/i18n/emailTemplates.ts';
import { plainText } from './emailParts.js';
import { brandEmail, emailBrands } from './emailBrand.js';
import { CUSTOMER_FROM, SUPPORT_EMAIL, esc } from './shared.js';

const LINK = '{{ .RedirectTo }}?token_hash={{ .TokenHash }}&amp;type=email';
const CODE = '{{ .Token }}';
/** Supabase signs each call; one older than this is refused, so a copied call can't be replayed later. */
const MAX_AGE_SECONDS = 5 * 60;

const fail = (status, message) =>
  new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

/**
 * Checks the Standard Webhooks signature Supabase puts on the call, with the hook's secret
 * (Cloudflare secret AUTH_EMAIL_HOOK_SECRET, "v1,whsec_..." as Supabase shows it).
 */
export async function verifyHook(secret, headers, body, now = Date.now()) {
  const id = headers.get('webhook-id');
  const stamp = headers.get('webhook-timestamp');
  const sigs = (headers.get('webhook-signature') || '').split(' ');
  if (!secret || !id || !stamp || !sigs.length) return false;
  if (Math.abs(now / 1000 - Number(stamp)) > MAX_AGE_SECONDS) return false;
  const raw = Uint8Array.from(atob(secret.replace(/^v1,/, '').replace(/^whsec_/, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${stamp}.${body}`)));
  return sigs.some((s) => s.replace(/^v1,/, '') === expected);
}

/** The sign-in email for one person, as a Resend message, before any branding. */
export function signInMessage({ email, lang, kind, link, token }) {
  const page = signInPage(matchLanguage(lang) ?? 'en', kind);
  const html = page.html.split(LINK).join(esc(link)).split(CODE).join(esc(token));
  return { from: CUSTOMER_FROM, reply_to: SUPPORT_EMAIL, to: [email], subject: page.subject, html, text: plainText(html) };
}

export async function authEmail(request, env, send = fetch, now = Date.now()) {
  if (request.method !== 'POST') return fail(405, 'POST only');
  const body = await request.text();
  if (!(await verifyHook(env.AUTH_EMAIL_HOOK_SECRET, request.headers, body, now))) return fail(401, 'Not signed');
  let hook;
  try {
    hook = JSON.parse(body);
  } catch {
    return fail(400, 'Bad request');
  }
  const user = hook?.user || {};
  const data = hook?.email_data || {};
  if (!user.email || !data.token_hash || !env.RESEND_API_KEY) return fail(400, 'Bad request');
  // A first sign-in gets the welcome wording (Supabase's Confirm signup template); every other kind
  // of email the app uses is a sign-in link and code (Magic Link).
  const kind = data.email_action_type === 'signup' ? 'confirm-signup' : 'magic-link';
  const base = data.redirect_to || data.site_url || 'https://bergeronmaps.com/app/';
  const message = signInMessage({
    email: user.email,
    lang: user.user_metadata?.lang,
    kind,
    link: `${base}?token_hash=${encodeURIComponent(data.token_hash)}&type=email`,
    token: String(data.token || ''),
  });
  const brands = await emailBrands(env, send, [user.id]);
  const res = await send('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify(brandEmail(message, brands.get(user.id) ?? null)),
  });
  if (!res.ok) {
    console.error('Sign-in email failed', res.status);
    return fail(502, 'The email could not be sent. Try again in a minute.');
  }
  return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
}
