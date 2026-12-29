import { createContext, useContext } from 'react';
import type { ShownBrand } from '../model/branding';

/**
 * The white-label brand shown on the current page (cloud/BrandScope.tsx sets it), or null for
 * Bergeron Maps. The logo components (ui/Brand.tsx) and QR signs read it, so every place our logo
 * appears shows the company's instead.
 */
export const BrandContext = createContext<ShownBrand | null>(null);

export const useShownBrand = () => useContext(BrandContext);

/**
 * Puts a white-label company's name where product copy says "Bergeron Maps" ("Welcome to Bergeron
 * Maps"). Every translation keeps the name as written, so this works after translating. Only for
 * copy about the product: copy about us as the provider (contracts, support, legal) keeps our name.
 */
export function useBrandText(): (text: string) => string {
  const custom = useShownBrand();
  return (text) => (custom ? text.replaceAll('Bergeron Maps', custom.name) : text);
}
