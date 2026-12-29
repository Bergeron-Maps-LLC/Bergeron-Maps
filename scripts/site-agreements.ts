/**
 * Builds the documents the purchase page shows on its Agreements step
 * (site/get-your-map/agreements.json), so a buyer reads each one inside the page and scrolls to its end
 * before the tick box opens (site/get-your-map/page.js). Made from the same text as the legal pages:
 * the Customer Agreement, Privacy Policy and Terms of Use in site/src/legal/, and the EULA the app shows
 * (src/legal/eulaText.ts). The DPA, SLA and AUP are Exhibits C, B and D of the Customer Agreement, so
 * they are cut from it at their headings; the Customer Agreement itself is everything before Exhibit B.
 *
 * Run: npx vite-node scripts/site-agreements.ts   (npm run build:site runs it too)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { EULA_TEXT } from '../src/legal/eulaText';

const OUT = 'site/get-your-map/agreements.json';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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

function eulaHtml(): string {
  const p = (t: string) => `<p>${esc(t)}</p>`;
  return [
    ...EULA_TEXT.intro.map(p),
    ...EULA_TEXT.sections.flatMap((s) => [`<h2>${esc(s.heading)}</h2>`, ...s.paragraphs.map(p)]),
  ].join('\n');
}

/** Each document's text by the key the purchase page and worker/orders.js (AGREEMENTS) use. */
export function agreementTexts(): Record<string, string> {
  const msa = legal('customer-agreement.html');
  return {
    msa: cut(msa, null, 'exhibit-b'),
    dpa: cut(msa, 'exhibit-c', 'exhibit-d'),
    sla: cut(msa, 'exhibit-b', 'exhibit-c'),
    aup: cut(msa, 'exhibit-d', null),
    eula: eulaHtml(),
    privacy: legal('privacy.html'),
    terms: legal('terms.html'),
  };
}

export const agreementsJson = () => JSON.stringify(agreementTexts()) + '\n';

// Write when run as a script, not when the guard test imports agreementsJson to compare.
if (!process.env.VITEST) writeFileSync(OUT, agreementsJson());
