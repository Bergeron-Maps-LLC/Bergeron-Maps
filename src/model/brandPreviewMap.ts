import { mapThumbnail, type ThumbShape, type Thumbnail } from './thumbnail';
import type { MapDocument } from './types';

/**
 * What the branding preview's phone shows: the company's own map (its first site floor, drawn as
 * plain boxes like a map card's picture) with one parking space picked, the way a visitor sees a
 * found space. The space nearest the middle is picked, so it is easy to spot.
 */
export interface BrandPreviewMap {
  name: string;
  thumb: Thumbnail;
  /** The picked space, painted in the brand color, or null when the floor has no spaces. */
  picked: (ThumbShape & { label: string }) | null;
}

export function brandPreviewMap(doc: MapDocument): BrandPreviewMap | null {
  const thumb = mapThumbnail(doc);
  if (!thumb) return null;
  const floor = doc.floors.find((f) => !f.interiorOf) ?? doc.floors[0];
  const [vx, vy, vw, vh] = thumb.viewBox;
  const cx = vx + vw / 2;
  const cy = vy + vh / 2;
  let picked: BrandPreviewMap['picked'] = null;
  let best = Infinity;
  for (const o of floor.objects) {
    if (o.kind !== 'space' || o.hidden || !o.label) continue;
    const d = (o.x - cx) ** 2 + (o.y - cy) ** 2;
    if (d >= best) continue;
    best = d;
    picked = {
      x: o.x,
      y: o.y,
      width: o.width,
      height: o.height,
      rotation: o.rotation || 0,
      fill: '',
      opacity: 1,
      label: o.label,
    };
  }
  return { name: doc.name, thumb, picked };
}
