import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { checkDomains, domainCheck, domainPing, pointsAtUs } from '../../worker/domains.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { fromApp, isCustomerHost } from '../../worker/shared.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import worker from '../../worker/index.js';

/** White-label map addresses (worker/domains.js, migration 20261229020000). */
const env = {
  SUPABASE_URL: 'https://db.example',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x',
};
const CO = '11111111-2222-3333-4444-555555555555';
const dns = (data: string | null) => Response.json({ Status: 0, Answer: data ? [{ type: 5, data }] : undefined });

/** A stand-in for Google DNS and Supabase: the lead may ask, and the row waits for its record. */
function backend({
  may = true,
  row = { company_id: CO, domain: 'maps.companyname.com', domain_live: false },
  cname = 'customers.bergeronmaps.com.',
} = {}) {
  return vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.startsWith('https://dns.google/')) return dns(cname);
    if (url.includes('/rpc/can_edit_branding')) return Response.json(may);
    if (url.includes('/company_branding') && _init?.method === 'PATCH') return new Response(null, { status: 204 });
    if (url.includes('/company_branding')) return Response.json(row ? [row] : []);
    throw new Error(`unexpected ${url}`);
  });
}
const ask = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://bergeronmaps.com/api/domain-check', {
    method: 'POST',
    headers: { origin: 'https://bergeronmaps.com', authorization: 'Bearer user-token', ...headers },
    body: JSON.stringify(body),
  });

describe('map address hosts', () => {
  it('treats any address but ours and the workers.dev copies as a company’s own', () => {
    expect(isCustomerHost('maps.companyname.com')).toBe(true);
    expect(isCustomerHost('bergeronmaps.com')).toBe(false);
    expect(isCustomerHost('www.bergeronmaps.com')).toBe(false);
    expect(isCustomerHost('pr-12-bergeron-maps.example.workers.dev')).toBe(false);
  });

  it('accepts app calls from our pages, or from a company’s address to itself only', () => {
    const call = (url: string, origin: string) => fromApp(new Request(url, { headers: { origin } }));
    expect(call('https://bergeronmaps.com/api/x', 'https://bergeronmaps.com')).toBe(true);
    expect(call('https://maps.companyname.com/api/x', 'https://maps.companyname.com')).toBe(true);
    expect(call('https://maps.companyname.com/api/x', 'https://evil.example')).toBe(false);
    expect(call('https://bergeronmaps.com/api/x', 'https://maps.companyname.com')).toBe(false);
  });

  it('sends visitors on a company’s address into the app, never our marketing pages', async () => {
    const assets = { fetch: vi.fn(async () => new Response('page')) };
    for (const path of ['/', '/pricing/', '/app']) {
      const res = await worker.fetch(new Request(`https://maps.companyname.com${path}`), { ...env, ASSETS: assets });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('https://maps.companyname.com/app/');
    }
    const ours = await worker.fetch(new Request('https://bergeronmaps.com/pricing/'), { ...env, ASSETS: assets });
    expect(await ours.text()).toBe('page');
  });

  it('answers which address it was reached on', async () => {
    const res = domainPing(new Request('https://maps.companyname.com/api/domain-ping'));
    expect(await res.json()).toEqual({ host: 'maps.companyname.com' });
  });
});

describe('pointsAtUs', () => {
  it('is true only when the CNAME points at our fallback origin', async () => {
    expect(await pointsAtUs('maps.companyname.com', async () => dns('customers.bergeronmaps.com.'))).toBe(true);
    expect(await pointsAtUs('maps.companyname.com', async () => dns('Customers.BergeronMaps.com'))).toBe(true);
    expect(await pointsAtUs('maps.companyname.com', async () => dns('other.example.'))).toBe(false);
    expect(await pointsAtUs('maps.companyname.com', async () => dns(null))).toBe(false);
    expect(await pointsAtUs('maps.companyname.com', async () => new Response('', { status: 500 }))).toBe(false);
    expect(
      await pointsAtUs('maps.companyname.com', async () => {
        throw new Error('offline');
      }),
    ).toBe(false);
  });
});

describe('POST /api/domain-check', () => {
  it('marks the address live once its record points at us', async () => {
    const send = backend();
    const res = await domainCheck(ask({ company: CO }), env, send);
    expect(await res.json()).toEqual({ success: true, domain: 'maps.companyname.com', live: true });
    const may = send.mock.calls.find(([u]) => u.includes('can_edit_branding'))!;
    expect(new Headers(may[1]?.headers).get('authorization')).toBe('Bearer user-token');
    const patch = send.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(patch[0]).toContain(`company_id=eq.${CO}&domain=eq.maps.companyname.com`);
    expect(JSON.parse(String(patch[1]?.body))).toMatchObject({ domain_live: true });
  });

  it('records the check and stays waiting while the record is missing', async () => {
    const send = backend({ cname: '' });
    const res = await domainCheck(ask({ company: CO }), env, send);
    expect(await res.json()).toMatchObject({ live: false });
    const patch = send.mock.calls.find(([, i]) => i?.method === 'PATCH')!;
    expect(JSON.parse(String(patch[1]?.body))).toMatchObject({ domain_live: false });
  });

  it('does not look up an address that is already live', async () => {
    const send = backend({ row: { company_id: CO, domain: 'maps.companyname.com', domain_live: true } });
    expect(await (await domainCheck(ask({ company: CO }), env, send)).json()).toMatchObject({ live: true });
    expect(send.mock.calls.some(([u]) => u.startsWith('https://dns.google/'))).toBe(false);
  });

  it('refuses people who can’t change the company’s branding, other sites and bad input', async () => {
    expect((await domainCheck(ask({ company: CO }), env, backend({ may: false }))).status).toBe(403);
    expect((await domainCheck(ask({ company: CO }, { origin: 'https://evil.example' }), env, backend())).status).toBe(
      403,
    );
    expect((await domainCheck(ask({ company: CO }, { authorization: '' }), env, backend())).status).toBe(401);
    expect((await domainCheck(ask({ company: 'x' }), env, backend())).status).toBe(400);
    expect((await domainCheck(ask({ company: CO }), env, backend({ row: null as never }))).status).toBe(404);
  });
});

describe('the daily check', () => {
  it('checks every address still waiting', async () => {
    const send = backend();
    await checkDomains(env, send);
    expect(send.mock.calls[0][0]).toContain('domain_live=is.false');
    expect(send.mock.calls.filter(([, i]) => i?.method === 'PATCH')).toHaveLength(1);
  });
});
