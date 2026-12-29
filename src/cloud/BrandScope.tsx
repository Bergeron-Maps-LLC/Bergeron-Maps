import { useEffect, useMemo, type ReactNode } from 'react';
import { brandVars, shownBrand, type Branding } from '../model/branding';
import { BrandContext } from '../ui/brandContext';
import { brandFileUrl } from './brandingStore';
import { setLinkDomain } from './linkBase';

/**
 * Shows a white-label company's brand in place of Bergeron Maps on everything inside it: the logo
 * components read it (ui/Brand.tsx), its colors go on the page as the same CSS variables the
 * themes use (model/branding.ts brandVars), and the browser tab shows its name and icon. A company
 * without white-label passes through untouched.
 */
export function BrandScope({
  branding,
  companyName,
  children,
}: {
  branding: Branding;
  companyName: string;
  children: ReactNode;
}) {
  const brand = useMemo(() => shownBrand(branding, companyName, brandFileUrl), [branding, companyName]);
  const vars = useMemo(() => (brand ? brandVars(branding) : {}), [brand, branding]);
  const tabIcon = brand ? (brand.iconUrl ?? brand.logoUrl) : null;
  const varsKey = JSON.stringify(vars);

  // Colors on the page root, so dialogs and menus drawn outside this tree get them too.
  useEffect(() => {
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) root.setProperty(k, v);
    return () => {
      for (const k of Object.keys(vars)) root.removeProperty(k);
    };
    // varsKey stands for vars: a new object with the same colors needs no repaint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [varsKey]);

  // The tab's name and icon, and the phone browser's bar in the company's top bar color.
  const barColor = vars['--chrome'] ?? null;
  useEffect(() => {
    if (!brand) return;
    const title = document.title;
    document.title = brand.name;
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const themeBefore = themeMeta?.content;
    if (themeMeta && barColor) themeMeta.content = barColor;
    const links = tabIcon
      ? [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]')]
      : [];
    const before = links.map((l) => ({ href: l.getAttribute('href'), type: l.getAttribute('type') }));
    for (const l of links) {
      l.removeAttribute('type'); // the icon may be a JPG or WebP, not the PNG the page names
      l.href = tabIcon!;
    }
    return () => {
      document.title = title;
      if (themeMeta && themeBefore) themeMeta.content = themeBefore;
      links.forEach((l, i) => {
        if (before[i].href) l.setAttribute('href', before[i].href!);
        if (before[i].type) l.setAttribute('type', before[i].type!);
      });
    };
  }, [brand?.name, tabIcon, barColor]);

  // Links and QR codes made here use the company's own address once it is live (cloud/linkBase.ts).
  const liveDomain = branding.enabled && branding.domainLive ? branding.domain : null;
  useEffect(() => {
    setLinkDomain(liveDomain);
    return () => setLinkDomain(null);
  }, [liveDomain]);

  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}
