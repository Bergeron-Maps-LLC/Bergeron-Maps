import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { authEmail, signInMessage, verifyHook } from '../../worker/authEmail.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { brandEmail, emailBrand } from '../../worker/emailBrand.js';

/**
 * Supabase's Send Email hook (worker/authEmail.js) and white-label email branding
 * (worker/emailBrand.js, migration 20261229010000).
 */
const SECRET_BYTES = 'test-hook-secret-bytes-0123456789';
const SECRET = `v1,whsec_${btoa(SECRET_BYTES)}`;
const NOW = Date.parse('2026-12-29T12:00:00Z');
const env = {
  AUTH_EMAIL_HOOK_SECRET: SECRET,
  RESEND_API_KEY: 're_test',
  SUPABASE_URL: 'https://db.example',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x',
};
const BRAND_ROW = {
  user_id: 'u1',
  company_name: 'Company',
  display_name: 'Company Parking',
  logo_path: 'c1/logo-abc.png',
  brand_color: '#0f766e',
  bar_color: '#ffffff',
};

async function sign(body: string, id = 'msg_1', stamp = String(NOW / 1000)) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(SECRET_BYTES),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${stamp}.${body}`));
  return {
    'webhook-id': id,
    'webhook-timestamp': stamp,
    'webhook-signature': `v1,${btoa(String.fromCharCode(...new Uint8Array(sig)))}`,
  };
}
const hookBody = (type = 'magiclink', lang = 'es') =>
  JSON.stringify({
    user: { id: 'u1', email: 'pat@company.test', user_metadata: { lang } },
    email_data: {
      token: '123456',
      token_hash: 'hash-abc',
      redirect_to: 'https://bergeronmaps.com/app/',
      email_action_type: type,
      site_url: 'https://bergeronmaps.com',
    },
  });
async function call(body: string, headers?: Record<string, string>, brands: unknown[] = []) {
  const sent: { url: string; body: unknown }[] = [];
  const send = vi.fn(async (url: string, init: RequestInit = {}) => {
    sent.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith('/rpc/email_brands')) return new Response(JSON.stringify(brands));
    return new Response(JSON.stringify({ id: 'email_1' }));
  });
  const req = new Request('https://bergeronmaps.com/api/auth-email', {
    method: 'POST',
    headers: headers ?? (await sign(body)),
    body,
  });
  const res = await authEmail(req, env, send, NOW);
  const email = sent.find((s) => s.url === 'https://api.resend.com/emails')?.body as Record<string, string> | undefined;
  return { res, email };
}

describe('the Send Email hook', () => {
  it('refuses a call that Supabase did not sign, or one that is too old', async () => {
    const body = hookBody();
    expect(
      (await call(body, { 'webhook-id': 'x', 'webhook-timestamp': String(NOW / 1000), 'webhook-signature': 'v1,bad' }))
        .res.status,
    ).toBe(401);
    const old = await sign(body, 'msg_1', String(NOW / 1000 - 3600));
    expect((await call(body, old)).res.status).toBe(401);
    expect(await verifyHook(SECRET, new Headers(await sign(body)), body, NOW)).toBe(true);
  });

  it('sends our sign-in email in the person’s language, with the link and code filled in', async () => {
    const { res, email } = await call(hookBody('magiclink', 'es'));
    expect(res.status).toBe(200);
    expect(email!.from).toBe('Bergeron Maps <noreply@bergeronmaps.com>');
    expect(email!.to).toEqual(['pat@company.test']);
    expect(email!.subject).toBe('Inicie sesión en Bergeron Maps');
    expect(email!.html).toContain('href="https://bergeronmaps.com/app/?token_hash=hash-abc&amp;type=email"');
    expect(email!.html).toContain('>123456<');
    expect(email!.html).not.toContain('{{');
    expect(email!.text).toContain('123456');
  });

  it('uses the welcome wording on a first sign-in', async () => {
    const first = (await call(hookBody('signup', 'en'))).email!;
    const again = (await call(hookBody('magiclink', 'en'))).email!;
    expect(first.html).not.toBe(again.html);
  });

  it('puts a white-label company’s brand on it, and keeps our support details', async () => {
    const { email } = await call(hookBody('magiclink', 'en'), undefined, [BRAND_ROW]);
    expect(email!.from).toBe('Company Parking <noreply@bergeronmaps.com>');
    expect(email!.subject).toBe('Sign in to Company Parking');
    expect(email!.html).toContain('src="https://db.example/storage/v1/object/public/brand-assets/c1/logo-abc.png"');
    expect(email!.html).not.toContain('Bergeron Maps');
    expect(email!.html).not.toContain('lockup.png');
    expect(email!.html).toContain('support@bergeronmaps.com');
    expect(email!.html).toContain('background:#0f766e');
  });

  it('still sends ours when the brand can’t be looked up', async () => {
    const body = hookBody('magiclink', 'en');
    const send = vi.fn(async (url: string, _init?: RequestInit) =>
      url.endsWith('/rpc/email_brands') ? new Response('down', { status: 500 }) : new Response('{}'),
    );
    const req = new Request('https://bergeronmaps.com/api/auth-email', {
      method: 'POST',
      headers: await sign(body),
      body,
    });
    expect((await authEmail(req, env, send, NOW)).status).toBe(200);
    const sent = JSON.parse(String(send.mock.calls.find((c) => c[0] === 'https://api.resend.com/emails')![1]!.body));
    expect(sent.subject).toBe('Sign in to Bergeron Maps');
  });

  it('tells Supabase when the email service fails', async () => {
    const body = hookBody();
    const send = vi.fn(async (url: string) =>
      url.endsWith('/rpc/email_brands') ? new Response('[]') : new Response('no', { status: 500 }),
    );
    const req = new Request('https://bergeronmaps.com/api/auth-email', {
      method: 'POST',
      headers: await sign(body),
      body,
    });
    const res = await authEmail(req, env, send, NOW);
    expect(res.status).toBe(502);
    expect((await res.json()).error.http_code).toBe(502);
  });
});

describe('email branding', () => {
  it('names the company in a safe From line and uses its name when there is no logo', () => {
    const brand = emailBrand(
      { company_name: 'A "Quoted" <Co>', display_name: null, logo_path: null },
      env.SUPABASE_URL,
    );
    const out = brandEmail(
      signInMessage({ email: 'a@b.test', lang: 'en', kind: 'magic-link', link: 'https://x/', token: '1' }),
      brand,
    );
    expect(out.from).toBe('A Quoted Co <noreply@bergeronmaps.com>');
    expect(out.html).toContain('A &quot;Quoted&quot; &lt;Co&gt;</span>');
  });

  it('leaves an email alone without a brand', () => {
    const msg = { subject: 'Sign in to Bergeron Maps', html: '<p>Bergeron Maps</p>', text: 'x' };
    expect(brandEmail(msg, null)).toBe(msg);
    expect(emailBrand(null, env.SUPABASE_URL)).toBeNull();
  });
});
