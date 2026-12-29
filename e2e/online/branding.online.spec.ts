import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { createQuickLot } from '../../src/model/quickLot';
import { COMPANY, MockSupabase, SITE_A, USERS } from './mock-supabase';

/**
 * White-label branding (migrations 20261208010000, 20261229000000): the account lead of a company
 * with the add-on sets name, logo and colors in the branding window, picks a color from the logo,
 * and sees the live preview change. Everyone else never sees Branding. Then the brand replaces
 * Bergeron Maps for everyone in the company and for visitors on its public links.
 */
const LOGO = 'e2e/fixtures/brand-logo.png';

test('the account lead sets up branding: logo, eyedropper, hex code, live preview', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true });
  await db.install(USERS.owner);
  await page.goto('/');
  await page.getByTestId('nav-branding').click();
  await expect(page).toHaveURL(/#\/branding$/);
  await page.getByTestId('branding-edit').click();

  await page.getByTestId('branding-name').fill('Company Parking');
  await page.getByTestId('branding-logo').setInputFiles(LOGO);
  await expect(page.getByTestId('branding-logo-canvas')).toBeVisible();

  // Pick the brand color from the teal square at the logo's left.
  await page.getByRole('button', { name: 'Pick from logo' }).first().click();
  const canvas = page.getByTestId('branding-logo-canvas');
  const box = (await canvas.boundingBox())!;
  await canvas.click({ position: { x: box.width * (10 / 240), y: box.height / 2 } });
  await expect(page.getByTestId('branding-brandColor')).toHaveValue('#0f766e');

  // Type the top bar color as a short hex code.
  await page.getByTestId('branding-barColor').fill('#134E4A');
  const preview = page.getByRole('dialog').getByTestId('brand-preview');
  await expect(preview).toHaveCSS('--primary', '#0f766e');
  await expect(preview).toHaveCSS('--chrome', '#134e4a');

  await page.getByTestId('branding-save').click();
  await expect(page.getByRole('status')).toHaveText('Branding saved.');
  const saved = db.branding.get(COMPANY.id)!;
  expect(saved).toMatchObject({ display_name: 'Company Parking', brand_color: '#0f766e', bar_color: '#134e4a' });
  expect(String(saved.logo_path)).toMatch(new RegExp(`^${COMPANY.id}/logo-[0-9a-f]{64}\\.png$`));
  expect(db.brandFiles.has(String(saved.logo_path))).toBe(true);
});

test('a hard-to-read color is shown darker, and the window says so', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true });
  await db.install(USERS.owner);
  await page.goto('/#/branding');
  await page.getByTestId('branding-edit').click();
  await page.getByTestId('branding-brandColor').fill('#7a7a7a');
  await expect(page.getByText('Text on this color is hard to read')).toBeVisible();
});

test('Branding stays hidden without white-label', async ({ page }) => {
  const db = new MockSupabase(page);
  await db.install(USERS.owner);
  await page.goto('/');
  await expect(page.getByTestId('nav-team')).toBeVisible();
  await expect(page.getByTestId('nav-branding')).toHaveCount(0);
  await page.goto('/#/branding');
  await expect(page.getByTestId('branding-page')).toHaveCount(0);
});

test('managers never see Branding, even with white-label on', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true });
  await db.install(USERS.siteManager);
  await page.goto('/');
  await expect(page.getByTestId('nav-team')).toBeVisible();
  await expect(page.getByTestId('nav-branding')).toHaveCount(0);
});

test('an admin turns white-label on from All accounts', async ({ page }) => {
  const db = new MockSupabase(page);
  await db.install(USERS.admin);
  await page.goto('/#/admin');
  await page.getByTestId(`admin-pick-${COMPANY.name}`).click();
  await expect(page.getByTestId('white-label-status')).toContainText('White-label: off');
  await page.getByTestId('white-label-toggle').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByTestId('white-label-status')).toContainText('White-label: on');
  expect(db.branding.get(COMPANY.id)?.enabled).toBe(true);
});

test('opening #/branding directly waits for the branding instead of flashing the Maps page', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true });
  await db.install(USERS.owner);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route('https://mock.supabase.co/rest/v1/company_branding*', async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto('/#/branding');
  // Long enough for the Maps page to have drawn, had it been shown.
  await page.waitForTimeout(1500);
  await expect(page.getByText('Getting started')).toHaveCount(0);
  await expect(page.getByText('Loading…')).toBeVisible();
  release();
  await expect(page.getByTestId('branding-page')).toBeVisible();
});

const LOGO_PATH = `${COMPANY.id}/logo-${'a'.repeat(64)}.png`;
function brandedCompany(db: MockSupabase) {
  db.branding.set(COMPANY.id, {
    enabled: true,
    display_name: 'Company Parking',
    logo_path: LOGO_PATH,
    brand_color: '#0f766e',
    bar_color: '#134e4a',
  });
  db.brandFiles.set(LOGO_PATH, { type: 'image/png', body: readFileSync(LOGO) });
}

test('everyone in a white-label company sees its logo, name and colors in place of ours', async ({ page }) => {
  const db = new MockSupabase(page);
  brandedCompany(db);
  await db.install(USERS.siteManager);
  await page.goto('/');
  const logo = page.locator('.home-header .brand img.brand-custom-logo');
  await expect(logo).toHaveAttribute('alt', 'Company Parking');
  await expect(logo).toHaveJSProperty('complete', true);
  await expect(page.locator('.home-header .brand-mark')).toHaveCount(0);
  await expect(page.locator('html')).toHaveCSS('--chrome', '#134e4a');
  await expect(page.locator('html')).toHaveCSS('--primary', '#0f766e');
  await expect(page).toHaveTitle('Company Parking');
  await expect(page.locator('link[rel~="icon"]').first()).toHaveAttribute('href', new RegExp(LOGO_PATH));
});

test('product copy names the company too, not only the logo', async ({ page }) => {
  const db = new MockSupabase(page);
  brandedCompany(db);
  await db.install(USERS.owner);
  await page.goto('/');
  await expect(page.getByTestId('import-map')).toHaveAttribute(
    'title',
    'Open a map file downloaded from Company Parking',
  );
});

test('a company without white-label keeps Bergeron Maps', async ({ page }) => {
  const db = new MockSupabase(page);
  await db.install(USERS.siteManager);
  await page.goto('/');
  await expect(page.locator('.home-header .brand-mark')).toBeVisible();
  await expect(page.locator('.brand-custom-logo')).toHaveCount(0);
  await expect(page).toHaveTitle('Bergeron Maps');
});

test('our admin pages stay Bergeron Maps', async ({ page }) => {
  const db = new MockSupabase(page);
  brandedCompany(db);
  await db.install(USERS.admin);
  await page.goto('/#/admin');
  await expect(page.getByTestId(`admin-pick-${COMPANY.name}`)).toBeVisible();
  await expect(page.locator('.home-header .brand-mark')).toBeVisible();
  await expect(page.locator('.brand-custom-logo')).toHaveCount(0);
});

test('visitors on a public link see the company’s logo and colors', async ({ page }) => {
  const db = new MockSupabase(page);
  brandedCompany(db);
  const mapId = 'a0000000-0000-4000-8000-0000000000bb';
  db.maps.push({
    id: mapId,
    company_id: COMPANY.id,
    facility_id: SITE_A.id,
    name: 'Visitor lot',
    draft: createQuickLot('Visitor lot', { floors: 1, rows: 2, spacesPerRow: 6, accessible: 0 }) as never,
    revision: 1,
    slot: 1,
  });
  db.published.set(mapId, { isPublic: true });
  await db.install();
  await page.goto(`/#/view/${SITE_A.slug}/${mapId}`);
  await expect(page.getByTestId('viewer-facility')).toHaveText('Visitor lot');
  await expect(page.getByTestId('viewer-brand')).toHaveAttribute('alt', 'Company Parking');
  await expect(page.locator('html')).toHaveCSS('--primary', '#0f766e');
  await expect(page).toHaveTitle('Company Parking');
});

test('a light top bar keeps everything on it readable, and a light brand color reads as text', async ({ page }) => {
  const db = new MockSupabase(page);
  brandedCompany(db);
  db.branding.set(COMPANY.id, { ...db.branding.get(COMPANY.id), brand_color: '#f59e0b', bar_color: '#ffffff' });
  await db.install(USERS.owner);
  await page.goto('/');
  // The account button and its border take the bar's dark text, not the navy bar's white.
  await expect(page.locator('.account-btn')).toHaveCSS('color', 'rgb(15, 23, 42)');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#ffffff');
  const ink = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--primary-ink'));
  expect(ink).not.toBe('#f59e0b');
});

test('the preview shows the company’s own live map, with a space picked in the brand color', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true, brand_color: '#0f766e' });
  const doc = createQuickLot('Main garage', { floors: 1, rows: 3, spacesPerRow: 9, accessible: 0 });
  db.maps.push({
    id: doc.id,
    company_id: COMPANY.id,
    facility_id: SITE_A.id,
    name: doc.name,
    draft: doc as unknown as Record<string, unknown>,
    revision: 1,
    slot: 1,
  });
  db.published.set(doc.id, { isPublic: false, revision: 1 });
  await db.install(USERS.owner);
  await page.goto('/#/branding');
  const preview = page.getByTestId('brand-preview');
  await expect(preview.getByTestId('brand-preview-own-map')).toBeVisible();
  await expect(preview).toContainText('Main garage');
  await expect(preview).toContainText(/Space B\d/);
});

test('on a 320px phone a long company name shortens, and the account button stays on screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true, display_name: 'Company Parking and Valet Services' });
  await db.install(USERS.owner);
  await page.goto('/#/team');
  const account = page.locator('.home-header .account-btn');
  await expect(account).toBeVisible();
  const box = (await account.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
