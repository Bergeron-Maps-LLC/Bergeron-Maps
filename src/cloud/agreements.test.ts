import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { AGREEMENTS } from '../../worker/orders.js';
import { EULA_VERSION } from '../model/eula';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { AGREEMENT_LINKS } from '../../worker/emailParts.js';
import { agreementsJson } from '../../scripts/site-agreements';

// The purchase page's Agreements step and the server's list must name the same documents, or no buyer
// could pay (the server refuses an order that misses one) or a ticked document would go unrecorded.
describe('purchase page agreements', () => {
  const page = readFileSync('site/get-your-map/index.html', 'utf8');
  const boxes = [...page.matchAll(/name="agreement" value="([a-z]+)"/g)].map((m) => m[1]);

  it('has one tick box for each document the server records, and no others', () => {
    expect(boxes.sort()).toEqual(Object.keys(AGREEMENTS).sort());
  });
  it('records the EULA at the version the app asks people to agree to', () => {
    expect(AGREEMENTS.eula).toBe(EULA_VERSION);
  });
  it('links each exhibit to a heading that exists on the Customer Agreement page', () => {
    const agreement = readFileSync('site/customer-agreement/index.html', 'utf8');
    for (const id of ['exhibit-b', 'exhibit-c', 'exhibit-d']) {
      expect(page).toContain(`/customer-agreement/#${id}"`);
      expect(agreement).toContain(`id="${id}"`);
    }
  });

  it('shows the current text of each document (run npm run build:site after changing a legal page)', () => {
    expect(readFileSync('site/get-your-map/agreements.json', 'utf8')).toBe(agreementsJson());
    const texts = JSON.parse(agreementsJson()) as Record<string, string>;
    for (const key of Object.keys(AGREEMENTS)) expect(texts[key].length).toBeGreaterThan(500);
  });
  it('gives the customer the same documents in their emails, in the same order', () => {
    const links = [...page.matchAll(/href="([^"]+)" target="_blank" rel="noopener">Open in a new tab/g)].map(
      (m) => m[1],
    );
    expect(AGREEMENT_LINKS.map(([, href]: [string, string]) => href.replace('https://bergeronmaps.com', ''))).toEqual(
      links,
    );
  });
});
