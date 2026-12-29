/**
 * Builds the documents the purchase page shows on its Agreements step
 * (site/get-your-map/agreements.json), so a buyer reads each one inside the page and scrolls to its end
 * before the tick box opens (site/get-your-map/page.js). Only the MSA, DPA and SLA (Kegan and Alex,
 * 2026-12-29), all from the Customer Agreement page's text (site/src/legal/customer-agreement.html):
 * the DPA and SLA are its Exhibits C and B, cut at their headings, and the MSA is everything before Exhibit B.
 *
 * Run: npx vite-node scripts/site-agreements.ts   (npm run build:site runs it too)
 */
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = 'site/get-your-map/agreements.json';

const legal = (file: string) =>
  readFileSync(`site/src/legal/${file}`, 'utf8')
    .replace(/<!--[\s\S]*?-->\s*/g, '')
    .trim();

/** The part of `html` from the heading with `from` as its id up to the heading with `to` (or the end). */
function cut(html: string, from: string | null, to: string | null): string {
  const at = (id: string) => {
    const i = html.indexOf(`<h2 id="${id}">`);
    if (i < 0) throw new Error(`No heading with id ${id} in the Customer Agreement`);
    return i;
  };
  return html.slice(from ? at(from) : 0, to ? at(to) : html.length).trim();
}

/** Each document's text by the key the purchase page and worker/orders.js (AGREEMENTS) use. */
export function agreementTexts(): Record<string, string> {
  const msa = legal('customer-agreement.html');
  return {
    msa: cut(msa, null, 'exhibit-b'),
    dpa: cut(msa, 'exhibit-c', 'exhibit-d'),
    sla: cut(msa, 'exhibit-b', 'exhibit-c'),
  };
}

export const agreementsJson = () => JSON.stringify(agreementTexts()) + '\n';

// Write when run as a script, not when the guard test imports agreementsJson to compare.
if (!process.env.VITEST) writeFileSync(OUT, agreementsJson());
