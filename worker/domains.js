// White-label map addresses (2026-12-29, migration 20261229020000). An admin sets a company's
// address (maps.companyname.com) in All accounts; someone with access to the company's DNS adds one
// CNAME record pointing it at FALLBACK_ORIGIN; Cloudflare for SaaS then serves our Worker there
// (docs/HOSTING.md, "Company map addresses"). This file checks when the record is in place:
//
//   POST /api/domain-check {company}   from the Branding page (account lead) or All accounts
//                                      (admin), which ask about once a minute while it waits
//   the daily cron                     every address still waiting
//   GET  /api/domain-ping              answers which address it was reached on
//
// The check asks Google's public DNS (dns.google) for the address's CNAME. A company whose own
// Cloudflare proxies the record hides the CNAME; an admin marks those live by hand.

import { fromApp, reply, serviceHeaders } from './shared.js';

/** Where every company address points (a proxied record in our zone; docs/HOSTING.md). */
export const FALLBACK_ORIGIN = 'customers.bergeronmaps.com';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function domainPing(request) {
  return new Response(JSON.stringify({ host: new URL(request.url).hostname }), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
  });
}

/** True when the address's CNAME points at our fallback origin. */
export async function pointsAtUs(domain, send = fetch) {
  try {
    const res = await send(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=CNAME`, {
      headers: { accept: 'application/dns-json' },
      signal: globalThis.AbortSignal?.timeout(4000),
    });
    if (!res.ok) return false;
    const answer = (await res.json())?.Answer || [];
    return answer.some((a) => String(a.data || '').toLowerCase().replace(/\.$/, '') === FALLBACK_ORIGIN);
  } catch {
    return false;
  }
}

const base = (env) => env.SUPABASE_URL.replace(/\/$/, '');
const ready = (env) => !!(env.SUPABASE_URL && env.SUPABASE_ANON_KEY && (env.SUPABASE_SERVICE_ROLE_KEY || '').trim());

/** Checks one company's waiting address and records the answer. Answers {domain, live}. */
async function checkOne(env, send, row) {
  const live = await pointsAtUs(row.domain, send);
  await send(`${base(env)}/rest/v1/company_branding?company_id=eq.${row.company_id}&domain=eq.${encodeURIComponent(row.domain)}`, {
    method: 'PATCH',
    headers: { ...serviceHeaders(env), prefer: 'return=minimal' },
    body: JSON.stringify({ domain_live: live, domain_checked_at: new Date().toISOString() }),
  });
  return { domain: row.domain, live };
}

export async function domainCheck(request, env, send = fetch) {
  if (request.method !== 'POST') return reply(405, { success: false, error: 'POST only' });
  if (!fromApp(request)) return reply(403, { success: false, error: 'Not allowed' });
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { success: false, error: 'Sign in first' });
  let company;
  try {
    company = String(JSON.parse((await request.text()).slice(0, 500))?.company || '');
  } catch {
    return reply(400, { success: false, error: 'Bad request' });
  }
  if (!UUID.test(company)) return reply(400, { success: false, error: 'Bad request' });
  if (!ready(env)) return reply(503, { success: false, error: 'Not set up' });
  // Only the company's account lead or our admins may ask (the same rule as changing branding).
  const may = await send(`${base(env)}/rest/v1/rpc/can_edit_branding`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_company: company }),
  });
  if (!may.ok || (await may.json()) !== true) return reply(403, { success: false, error: 'Not allowed' });
  const res = await send(
    `${base(env)}/rest/v1/company_branding?company_id=eq.${company}&enabled=is.true&select=company_id,domain,domain_live`,
    { headers: serviceHeaders(env) },
  );
  const row = res.ok ? (await res.json())[0] : null;
  if (!row?.domain) return reply(404, { success: false, error: 'No map address is set for this company' });
  if (row.domain_live) return reply(200, { success: true, domain: row.domain, live: true });
  return reply(200, { success: true, ...(await checkOne(env, send, row)) });
}

/** The daily cron: every address still waiting. */
export async function checkDomains(env, send = fetch) {
  if (!ready(env)) return;
  const res = await send(
    `${base(env)}/rest/v1/company_branding?enabled=is.true&domain_live=is.false&domain=not.is.null&select=company_id,domain`,
    { headers: serviceHeaders(env) },
  );
  if (!res.ok) return console.error('Map addresses could not be read', res.status);
  for (const row of await res.json()) await checkOne(env, send, row);
}
