import { useTr } from '../i18n/appText';
import { useEffect, useRef } from 'react';
import type { Branding } from '../model/branding';
import { checkDomain } from './brandingStore';

/** Where every company's map address points (worker/domains.js, docs/HOSTING.md). */
export const FALLBACK_ORIGIN = 'customers.bergeronmaps.com';
/** How often the Branding page asks whether a waiting address is live yet. */
const CHECK_EVERY_MS = 60_000;

/**
 * The Branding page's map address card. Our team sets the address (All accounts); until it reaches
 * the app the account lead sees "check back soon" and the record their DNS needs, and the page asks
 * the Worker about once a minute, reloading the branding when it goes live (Kegan, 2026-12-29).
 */
export function MapAddress({
  companyId,
  branding,
  onLive,
}: {
  companyId: string;
  branding: Branding;
  onLive: () => void;
}) {
  const t = useTr();
  const waiting = !!branding.domain && !branding.domainLive;
  // The latest onLive, so a parent re-render doesn't restart the checks.
  const live = useRef(onLive);
  live.current = onLive;
  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    const ask = async () => {
      const r = await checkDomain(companyId);
      if (alive && r?.live) live.current();
    };
    void ask();
    const timer = setInterval(() => void ask(), CHECK_EVERY_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [companyId, waiting]);

  const sub = branding.domain?.split('.')[0] ?? '';
  return (
    <section className="panel-card" data-testid="map-address">
      <h3>{t('Map address')}</h3>
      {!branding.domain ? (
        <p className="muted">
          {t('Your maps can open at your own address, like maps.companyname.com. Contact support and we’ll set it up.')}
        </p>
      ) : branding.domainLive ? (
        <p data-testid="map-address-live">
          {t('Your maps open at {address}.', { address: `https://${branding.domain}` })}
        </p>
      ) : (
        <>
          <p className="billing-status" role="status" data-testid="map-address-waiting">
            {t('Check back soon. We’re setting up {address} for your maps.', { address: branding.domain })}
          </p>
          <p className="muted small">
            {t(
              'This page checks on its own and switches over once the address works. If your IT team manages your company’s DNS, they add this record:',
            )}
          </p>
          <dl className="billing-rows">
            <div>
              <dt>{t('Type')}</dt>
              <dd>CNAME</dd>
            </div>
            <div>
              <dt>{t('Name')}</dt>
              <dd>{sub}</dd>
            </div>
            <div>
              <dt>{t('Points to')}</dt>
              <dd>{FALLBACK_ORIGIN}</dd>
            </div>
          </dl>
        </>
      )}
    </section>
  );
}
