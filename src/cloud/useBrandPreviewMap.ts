import { useEffect, useState } from 'react';
import { brandPreviewMap, type BrandPreviewMap } from '../model/brandPreviewMap';
import type { MapRepository } from '../storage/repository';

/** The company's maps as the preview's app panel lists them: one site, up to two maps. */
export interface BrandPreviewData {
  site: string;
  maps: { name: string; live: boolean }[];
  map: BrandPreviewMap | null;
}

/**
 * Loads what the branding preview shows of the company itself: its first live map (or first map,
 * when none is live yet) for the phone, and that site's maps for the app panel. Null until loaded,
 * and when the company has no maps, so the preview keeps its sample lot.
 */
export function useBrandPreviewMap(repo: MapRepository | null): BrandPreviewData | null {
  const [data, setData] = useState<BrandPreviewData | null>(null);
  useEffect(() => {
    if (!repo) return;
    let alive = true;
    void (async () => {
      try {
        const all = await repo.listMaps();
        const first = all.find((m) => m.publishedAt) ?? all[0];
        if (!first) return;
        const doc = (first.publishedAt ? await repo.getPublishedMap(first.id) : null) ?? (await repo.getMap(first.id));
        if (!alive) return;
        const maps = [first, ...all.filter((m) => m !== first && m.site === first.site)]
          .slice(0, 2)
          .map((m) => ({ name: m.name, live: !!m.publishedAt }));
        setData({ site: first.site, maps, map: doc ? brandPreviewMap(doc) : null });
      } catch {
        // The sample lot stays: the preview is about colors, not the map.
      }
    })();
    return () => {
      alive = false;
    };
  }, [repo]);
  return data;
}
