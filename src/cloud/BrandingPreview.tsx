import { useTr } from '../i18n/appText';
import type React from 'react';
import { brandVars, type Branding } from '../model/branding';
import type { BrandPreviewMap } from '../model/brandPreviewMap';
import type { BrandPreviewData } from './useBrandPreviewMap';

/**
 * The branding window's live preview: a small copy of the app (top bar, side bar, a site's maps)
 * and of the phone viewer with a space picked, painted with the colors and logo being chosen. It
 * uses the same CSS variables the branded app will (model/branding.ts brandVars), so what the
 * account lead sees here is what their team and visitors get. With `own`, it shows the company's own
 * site, maps and live map (useBrandPreviewMap.ts); without, a sample lot.
 */
export function BrandingPreview({
  branding,
  logoUrl,
  iconUrl,
  own,
}: {
  branding: Branding;
  logoUrl: string | null;
  iconUrl: string | null;
  own?: BrandPreviewData | null;
}) {
  const t = useTr();
  const vars = brandVars(branding) as React.CSSProperties;
  const name = branding.displayName?.trim() || t('Your company');
  const mark = iconUrl ?? logoUrl;
  const map = own?.map ?? null;
  const rows = own?.maps.length
    ? own.maps.map((m) => ({ name: m.name, state: m.live ? t('Live') : t('Draft') }))
    : [
        { name: t('North lot'), state: t('Live') },
        { name: t('Garage'), state: t('Draft') },
      ];
  return (
    <div className="brand-preview" style={vars} aria-label={t('Live preview')} role="img" data-testid="brand-preview">
      <div className="brand-preview-app">
        <div className="brand-preview-bar">
          {logoUrl ? (
            <img src={logoUrl} alt="" className="brand-preview-logo" />
          ) : (
            <span className="brand-preview-name">{name}</span>
          )}
          <span className="brand-preview-user">{t('Account')}</span>
        </div>
        <div className="brand-preview-body">
          <div className="brand-preview-nav">
            <span className="on">{t('Maps')}</span>
            <span>{t('Sites & people')}</span>
            <span>{t('Training')}</span>
          </div>
          <div className="brand-preview-main">
            <div className="brand-preview-head">
              <strong>{own?.site ?? t('Site Name')}</strong>
              <span className="brand-preview-btn">{t('New map')}</span>
            </div>
            {rows.map((r, i) => (
              <div key={i} className="brand-preview-row">
                <span className="brand-preview-map-name">{r.name}</span>
                <span>{r.state}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="brand-preview-phone">
        <div className="brand-preview-bar">
          {mark && <img src={mark} alt="" className="brand-preview-icon" />}
          <span className="brand-preview-name">{map?.name ?? t('North lot')}</span>
        </div>
        {map ? (
          <OwnMap map={map} />
        ) : (
          <div className="brand-preview-lot">
            {Array.from({ length: 16 }, (_, i) => (
              <span key={i} className={i === 9 ? 'picked' : undefined}>
                {i + 1}
              </span>
            ))}
          </div>
        )}
        <div className="brand-preview-card">
          <span>{map?.picked ? t('Space {label}', { label: map.picked.label }) : t('Space 10')}</span>
          <span className="brand-preview-btn">{t('Directions')}</span>
        </div>
      </div>
    </div>
  );
}

/** The company's own floor, as on its map card, with the picked space in the brand color. */
function OwnMap({ map }: { map: BrandPreviewMap }) {
  const box = (s: { x: number; y: number; width: number; height: number; rotation: number }) => ({
    x: s.x - s.width / 2,
    y: s.y - s.height / 2,
    width: s.width,
    height: s.height,
    transform: s.rotation ? `rotate(${s.rotation} ${s.x} ${s.y})` : undefined,
  });
  return (
    <svg
      className="brand-preview-map"
      viewBox={map.thumb.viewBox.join(' ')}
      preserveAspectRatio="xMidYMid meet"
      data-testid="brand-preview-own-map"
    >
      {map.thumb.shapes.map((s, i) => (
        <rect
          key={i}
          {...box(s)}
          fill={s.fill}
          fillOpacity={s.opacity}
          stroke={s.outline ? '#64748b' : undefined}
          strokeWidth={s.outline ? 0.75 : undefined}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {map.picked && <rect {...box(map.picked)} className="brand-preview-picked" />}
    </svg>
  );
}
