import { msg, useTr } from '../i18n/appText';
import { useMemo, useRef, useState } from 'react';
import { createMap } from '../model/factory';
import {
  clampQuickLot,
  createQuickLot,
  QUICK_LOT_DEFAULTS,
  QUICK_LOT_LIMITS,
  quickLotTotal,
  type QuickLotSpec,
} from '../model/quickLot';
import type { MapDocument } from '../model/types';
import { Dialog } from '../ui/Dialog';
import { LotPreview } from './LotPreview';

const FIELDS: { key: keyof QuickLotSpec; label: string; hint: string }[] = [
  { key: 'floors', label: msg('Floors'), hint: msg('1 for a surface lot') },
  { key: 'rows', label: msg('Rows per floor'), hint: msg('Lettered A, B, C…') },
  { key: 'spacesPerRow', label: msg('Spaces per row'), hint: msg('Numbered 1, 2, 3…') },
  { key: 'accessible', label: msg('Accessible spaces'), hint: msg('Start of row A') },
];

/**
 * New map, built for the busy manager: answer four numbers and get a full,
 * numbered layout to adjust, or start from an empty canvas.
 */
export function NewMapDialog({
  site,
  onCreate,
  onClose,
}: {
  site?: string;
  onCreate: (doc: MapDocument, site?: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const t = useTr();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'quick' | 'blank'>('quick');
  // A double-click (or Enter then a click) must not create the map twice and use up two slots.
  const busy = useRef(false);
  const [creating, setCreating] = useState(false);
  const [raw, setRaw] = useState<Record<keyof QuickLotSpec, string>>({
    floors: String(QUICK_LOT_DEFAULTS.floors),
    rows: String(QUICK_LOT_DEFAULTS.rows),
    spacesPerRow: String(QUICK_LOT_DEFAULTS.spacesPerRow),
    accessible: String(QUICK_LOT_DEFAULTS.accessible),
  });
  const spec = clampQuickLot({
    floors: Number(raw.floors),
    rows: Number(raw.rows),
    spacesPerRow: Number(raw.spacesPerRow),
    accessible: Number(raw.accessible),
  });
  const preview = useMemo(
    () => createQuickLot('preview', spec),
    [spec.floors, spec.rows, spec.spacesPerRow, spec.accessible],
  );
  const total = quickLotTotal(spec);

  // A new site needs a real name; otherwise empty "Untitled site" entries pile up on the home page.
  const needsName = !site && !name.trim();
  const fallback = t('New map');
  const create = async () => {
    if (needsName || busy.current) return;
    busy.current = true;
    setCreating(true);
    try {
      const title = name.trim() || fallback;
      await onCreate(mode === 'quick' ? createQuickLot(title, spec) : createMap(title), site);
    } finally {
      busy.current = false;
      setCreating(false);
    }
  };

  return (
    <Dialog
      title={site ? t('New map at {site}', { site }) : t('New site map')}
      wide
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button
            className="btn primary"
            onClick={() => void create()}
            disabled={needsName || creating}
            title={needsName ? t('Enter a site name first') : undefined}
            data-testid="create-map"
          >
            {mode === 'quick'
              ? t.n(total, 'Create map with {n} space', 'Create map with {n} spaces')
              : t('Create blank map')}
          </button>
        </>
      }
    >
      <form
        className="new-map"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <label className="stack">
          {site ? t('Map name') : t('Site name')}
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={site ? t('e.g. Overflow lot') : t('Site Name')}
            maxLength={80}
            data-testid="map-name-input"
          />
        </label>

        <div className="segmented" role="radiogroup" aria-label={t('How to start')}>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'quick'}
            className={mode === 'quick' ? 'on' : ''}
            onClick={() => setMode('quick')}
            data-testid="mode-quick"
          >
            <strong>{t('Build it for me')}</strong>
            <span>{t('Answer four numbers, adjust after')}</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'blank'}
            className={mode === 'blank' ? 'on' : ''}
            onClick={() => setMode('blank')}
            data-testid="mode-blank"
          >
            <strong>{t('Start blank')}</strong>
            <span>{t('Draw everything yourself')}</span>
          </button>
        </div>

        {mode === 'quick' && (
          <div className="quick-lot">
            <div className="quick-fields">
              {FIELDS.map((f) => (
                <label key={f.key} className="stack">
                  {t(f.label)}
                  <input
                    type="number"
                    inputMode="numeric"
                    min={QUICK_LOT_LIMITS[f.key].min}
                    max={QUICK_LOT_LIMITS[f.key].max}
                    value={raw[f.key]}
                    onChange={(e) => setRaw({ ...raw, [f.key]: e.target.value })}
                    data-testid={`quick-${f.key}`}
                  />
                  <span className="hint">{t(f.hint)}</span>
                </label>
              ))}
            </div>
            <figure className="quick-preview">
              <LotPreview doc={preview} />
              <figcaption>
                {spec.floors > 1
                  ? t(
                      '{floors} floors, {spaces} spaces. Lanes, entrance, ramps and stairs are added for you. Move or renumber anything afterward.',
                      {
                        floors: spec.floors,
                        spaces: total,
                      },
                    )
                  : t.n(
                      total,
                      '{n} space. Lanes, entrance and exit are added for you. Move or renumber anything afterward.',
                      '{n} spaces. Lanes, entrance and exit are added for you. Move or renumber anything afterward.',
                    )}
              </figcaption>
            </figure>
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
