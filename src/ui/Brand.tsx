import type React from 'react';
/**
 * The Bergeron Maps brand: the "BM" monogram and the "BERGERON MAPS"
 * wordmark, traced to vectors from the official artwork. Both draw in
 * currentColor so they follow the surrounding text color.
 *
 * Inside a white-label company (ui/brandContext.ts) the same components show
 * that company's icon, logo and name instead, so no page has to know.
 */
import { useShownBrand } from './brandContext';
import monogram from '../assets/brand/monogram.svg?raw';
import wordmark from '../assets/brand/wordmark.svg?raw';

/** Lets the tile draw the compact icon version (CSS sets its 2.5:1 shape); bare headers keep the card shape. */
const monogramIcon = monogram.replace('<svg ', '<svg preserveAspectRatio="none" ');

/** The monogram on its black tile, used as the app mark. In a tile it is the compact icon version, 30% taller than the card, like the favicons (scripts/build-icons.mjs). */
export function BrandMark({ size = 32, title }: { size?: number; title?: string }) {
  const custom = useShownBrand();
  if (custom) {
    const src = custom.iconUrl ?? custom.logoUrl;
    return src ? (
      <img
        className="brand-custom-mark"
        src={src}
        alt={title ?? custom.name}
        style={{ height: size, maxWidth: size * 3 }}
      />
    ) : (
      // No picture saved yet: the company's first letter on its brand color, so the button still has a face.
      <span
        className="brand-custom-initial"
        role="img"
        aria-label={title ?? custom.name}
        style={{ width: size, height: size }}
      >
        {custom.name.charAt(0).toUpperCase()}
      </span>
    );
  }
  // Whole-pixel glyph box and offsets, so the mark's edges land on pixels and stay sharp on 1x screens.
  const gw = Math.round((size * 0.68) / 2) * 2; // about two thirds of the tile, leaving black space beside the B and the M
  const gh = Math.round(gw / 2.5);
  const vars = {
    width: size,
    height: size,
    '--gw': `${gw}px`,
    '--gh': `${gh}px`,
    '--gl': `${(size - gw) / 2}px`,
    '--gt': `${Math.floor((size - gh) / 2)}px`,
  } as React.CSSProperties;
  return (
    <span className="brand-mark" role="img" aria-label={title ?? 'Bergeron Maps'} style={vars}>
      <span className="brand-mark-glyph" dangerouslySetInnerHTML={{ __html: monogramIcon }} />
    </span>
  );
}

/** The spaced "BERGERON MAPS" wordmark, sized by its cap height. */
export function BrandWordmark({ height = 14 }: { height?: number }) {
  return (
    <span
      className="brand-wordmark"
      role="img"
      aria-label="Bergeron Maps"
      style={{ height }}
      dangerouslySetInnerHTML={{ __html: wordmark }}
    />
  );
}

/**
 * The logo at the left of the app's top bar: our monogram and wordmark, or a white-label company's
 * logo (its icon and name when it saved no logo).
 */
export function BrandLockup() {
  const custom = useShownBrand();
  if (!custom)
    return (
      <>
        <BrandMark size={36} />
        <BrandWordmark height={15} />
      </>
    );
  if (custom.logoUrl) return <img className="brand-custom-logo" src={custom.logoUrl} alt={custom.name} />;
  return (
    <>
      {custom.iconUrl && <img className="brand-custom-mark" src={custom.iconUrl} alt="" style={{ height: 32 }} />}
      <span className="brand-custom-name">{custom.name}</span>
    </>
  );
}
