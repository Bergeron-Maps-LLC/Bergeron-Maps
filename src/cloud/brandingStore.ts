import { useCallback, useEffect, useState } from 'react';
import { BRAND_FILE_TYPES, isOurHost, type Branding } from '../model/branding';
import { friendly, supabase } from './client';

/**
 * A company's white-label branding in the database (migration 20261208010000_company_branding):
 * the row in company_branding and the logo and icon files in the public `brand-assets` bucket,
 * named `<company id>/<logo|icon>-<sha256>.<type>` so a file never changes once stored.
 */
export const BRAND_BUCKET = 'brand-assets';

export const NO_BRANDING: Branding = {
  enabled: false,
  displayName: null,
  logoPath: null,
  iconPath: null,
  brandColor: null,
  barColor: null,
  domain: null,
  domainLive: false,
};

type Row = {
  enabled: boolean;
  display_name: string | null;
  logo_path: string | null;
  icon_path: string | null;
  brand_color: string | null;
  bar_color: string | null;
  domain?: string | null;
  domain_live?: boolean;
};

/** The address a stored logo or icon loads from. */
export const brandFileUrl = (path: string | null) =>
  path && supabase ? supabase.storage.publicUrl(BRAND_BUCKET, path) : null;

const fromRow = (r: Row | null): Branding =>
  r
    ? {
        enabled: r.enabled,
        displayName: r.display_name,
        logoPath: r.logo_path,
        iconPath: r.icon_path,
        brandColor: r.brand_color,
        barColor: r.bar_color,
        domain: r.domain ?? null,
        domainLive: r.domain_live === true,
      }
    : NO_BRANDING;

/**
 * The last branding seen for a company on this device, so a white-label team never sees the
 * Bergeron Maps logo flash while the row loads. It holds only what anyone with a map link sees.
 */
const cacheKey = (companyId: string) => `bm.branding.${companyId}`;
function cached(companyId: string | null): Branding {
  if (!companyId) return NO_BRANDING;
  try {
    const raw = localStorage.getItem(cacheKey(companyId));
    return raw ? { ...NO_BRANDING, ...(JSON.parse(raw) as Partial<Branding>) } : NO_BRANDING;
  } catch {
    return NO_BRANDING;
  }
}
function remember(companyId: string, b: Branding) {
  try {
    if (b.enabled) localStorage.setItem(cacheKey(companyId), JSON.stringify(b));
    else localStorage.removeItem(cacheKey(companyId));
  } catch {
    /* private browsing: the logo just loads a moment later */
  }
}

/**
 * The company's branding. Until the row arrives it is the copy kept on this device (or
 * `NO_BRANDING`), and `loaded` is false.
 */
export function useBranding(companyId: string | null): { branding: Branding; loaded: boolean; reload: () => void } {
  const [state, setState] = useState<{ for: string | null; branding: Branding }>({ for: null, branding: NO_BRANDING });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!companyId || !supabase) return;
    let alive = true;
    void supabase
      .from('company_branding')
      .select('enabled, display_name, logo_path, icon_path, brand_color, bar_color, domain, domain_live')
      .eq('company_id', companyId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive || error) return;
        const branding = fromRow(data as Row | null);
        remember(companyId, branding);
        setState({ for: companyId, branding });
      });
    return () => {
      alive = false;
    };
  }, [companyId, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const loaded = state.for === companyId;
  return { branding: loaded ? state.branding : cached(companyId), loaded, reload };
}

/**
 * The branding on a public map link, for visitors who aren't signed in: read with
 * get_public_branding, which answers only for a public, published map of a white-label company.
 * `companyName` is the fallback name when the company saved none.
 */
export function usePublicBranding(
  slug: string,
  mapId: string | undefined,
): { branding: Branding; companyName: string } {
  const [state, setState] = useState<{ branding: Branding; companyName: string }>({
    branding: NO_BRANDING,
    companyName: '',
  });
  useEffect(() => {
    if (!mapId || !supabase) return;
    let alive = true;
    void supabase.rpc('get_public_branding', { p_slug: slug, p_map: mapId }).then(({ data }) => {
      const r = ((data ?? []) as (Omit<Row, 'enabled'> & { company_name: string })[])[0];
      if (alive && r) setState({ branding: fromRow({ ...r, enabled: true }), companyName: r.company_name });
    });
    return () => {
      alive = false;
    };
  }, [slug, mapId]);
  return state;
}

/** Stores a logo or icon file and answers its path. */
export async function uploadBrandFile(companyId: string, kind: 'logo' | 'icon', file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const path = `${companyId}/${kind}-${hash}.${BRAND_FILE_TYPES[file.type]}`;
  await supabase!.storage.upload(BRAND_BUCKET, path, file, file.type);
  return path;
}

/** Saves the branding window. Answers a message to show, or null when saved. */
export async function saveBranding(companyId: string, b: Branding): Promise<string | null> {
  const { error } = await supabase!.rpc('set_company_branding', {
    p_company: companyId,
    p_display_name: b.displayName ?? '',
    p_logo_path: b.logoPath ?? '',
    p_icon_path: b.iconPath ?? '',
    p_brand_color: b.brandColor ?? '',
    p_bar_color: b.barColor ?? '',
  });
  return error ? friendly(error) : null;
}

/** Admins only: turns a company's branding on or off (on by default, migration 20261229030000). */
export const setWhiteLabel = (companyId: string, on: boolean) =>
  supabase!.rpc('admin_set_white_label', { p_company: companyId, p_on: on });

/**
 * On a company's own map address (maps.companyname.com), its brand for the screens before anyone
 * signs in: read with get_domain_brand, which answers only while white-label is on.
 */
export function useDomainBrand(): { branding: Branding; companyName: string } {
  const host = typeof window === 'undefined' ? '' : window.location.hostname;
  const ours = isOurHost(host);
  const [state, setState] = useState<{ branding: Branding; companyName: string }>(() => ({
    branding: ours ? NO_BRANDING : cached(`host:${host}`),
    companyName: '',
  }));
  useEffect(() => {
    if (ours || !supabase) return;
    let alive = true;
    void supabase.rpc('get_domain_brand', { p_host: host }).then(({ data, error }) => {
      if (!alive || error) return;
      const r = ((data ?? []) as (Omit<Row, 'enabled'> & { company_name: string })[])[0];
      const branding = r ? fromRow({ ...r, enabled: true, domain: host, domain_live: true }) : NO_BRANDING;
      remember(`host:${host}`, branding);
      setState({ branding, companyName: r?.company_name ?? '' });
    });
    return () => {
      alive = false;
    };
  }, [host, ours]);
  return state;
}

/** Admins only: set or clear (empty) a company's map address. */
export const setCompanyDomain = (companyId: string, domain: string) =>
  supabase!.rpc('admin_set_company_domain', { p_company: companyId, p_domain: domain });

/** Admins only: mark a company's map address live, or not, by hand (when its DNS hides the record). */
export const setDomainLive = (companyId: string, live: boolean) =>
  supabase!.rpc('admin_set_domain_live', { p_company: companyId, p_live: live });

/** Asks the Worker to check whether the company's map address points at us yet (worker/domains.js). */
export async function checkDomain(companyId: string): Promise<{ live: boolean } | null> {
  try {
    const token = (await supabase!.auth.getSession()).data.session?.access_token;
    if (!token) return null;
    const res = await fetch('/api/domain-check', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ company: companyId }),
    });
    const body = (await res.json()) as { live?: boolean };
    return res.ok ? { live: body.live === true } : null;
  } catch {
    return null;
  }
}
