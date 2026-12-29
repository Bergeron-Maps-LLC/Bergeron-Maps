import { describe, expect, it } from 'vitest';
import { createMap } from './factory';
import { createQuickLot } from './quickLot';
import { brandPreviewMap } from './brandPreviewMap';

describe('brandPreviewMap', () => {
  it('draws the map and picks the space nearest its middle', () => {
    const doc = createQuickLot('North lot', { floors: 1, rows: 3, spacesPerRow: 9, accessible: 0 });
    const p = brandPreviewMap(doc)!;
    expect(p.name).toBe('North lot');
    expect(p.thumb.shapes.length).toBeGreaterThan(27);
    // Three rows of nine: a space in the middle row (lanes and the entrance shift the middle a little).
    expect(p.picked?.label).toMatch(/^B[3-7]$/);
  });

  it('gives nothing for an empty map, so the sample shows instead', () => {
    expect(brandPreviewMap(createMap('Empty'))).toBeNull();
  });
});
