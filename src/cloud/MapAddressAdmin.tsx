import { useTr } from '../i18n/appText';
import { useState } from 'react';
import { Dialog } from '../ui/Dialog';
import type { Branding } from '../model/branding';
import { setCompanyDomain, setDomainLive } from './brandingStore';
import { FALLBACK_ORIGIN } from './MapAddress';

/**
 * All accounts, under the white-label switch: a company's own map address (maps.companyname.com).
 * Our team sets it here, then does the outside steps in docs/HOSTING.md ("Company map addresses").
 * The Worker marks it live once its DNS points at us; "Mark live" is for DNS that hides the record.
 */
export function MapAddressAdmin({
  companyId,
  companyName,
  branding,
  act,
  reload,
}: {
  companyId: string;
  companyName: string;
  branding: Branding;
  act: (fn: () => PromiseLike<{ error: unknown }>, ok: string) => Promise<void>;
  reload: () => void;
}) {
  const t = useTr();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(branding.domain ?? '');
  const run = async (fn: () => PromiseLike<{ error: unknown }>, ok: string) => {
    await act(fn, ok);
    reload();
  };
  const save = () => {
    setEditing(false);
    const domain = value.trim().toLowerCase();
    void run(
      () => setCompanyDomain(companyId, domain),
      domain
        ? t('{company}’s map address is now {address}.', { company: companyName, address: domain })
        : t('{company}’s map address was removed.', { company: companyName }),
    );
  };
  const live = branding.domainLive;
  return (
    <div className="muted small admin-contract" data-testid="map-address-admin">
      {!branding.domain
        ? t('Map address: none')
        : live
          ? t('Map address: {address}, live', { address: branding.domain })
          : t('Map address: {address}, waiting for its DNS record', { address: branding.domain })}{' '}
      <button className="link" onClick={() => setEditing(true)} data-testid="map-address-edit">
        {branding.domain ? t('Change') : t('Set address')}
      </button>
      {branding.domain && (
        <>
          {' '}
          <button
            className="link"
            data-testid="map-address-live-toggle"
            onClick={() =>
              void run(
                () => setDomainLive(companyId, !live),
                live
                  ? t('{address} marked as not live.', { address: branding.domain ?? '' })
                  : t('{address} marked as live.', { address: branding.domain ?? '' }),
              )
            }
          >
            {live ? t('Mark not live') : t('Mark live')}
          </button>
        </>
      )}
      {editing && (
        <Dialog
          title={t('Map address for {company}', { company: companyName })}
          onClose={() => setEditing(false)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(false)}>
                {t('Cancel')}
              </button>
              <button className="btn primary" onClick={save} data-testid="map-address-save">
                {t('Save')}
              </button>
            </>
          }
        >
          <label className="brand-field">
            <span className="brand-label">{t('Address')}</span>
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              placeholder="maps.companyname.com"
              autoComplete="off"
              spellCheck={false}
              data-testid="map-address-input"
            />
          </label>
          <p className="muted small">
            {t(
              'Leave it empty to remove the address. After saving, add it as a custom hostname in Cloudflare and to Supabase’s redirect URLs. Their DNS needs a CNAME record pointing to {target}.',
              { target: FALLBACK_ORIGIN },
            )}
          </p>
        </Dialog>
      )}
    </div>
  );
}
