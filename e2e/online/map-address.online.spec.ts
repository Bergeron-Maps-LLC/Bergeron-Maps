import { expect, test } from '@playwright/test';
import { COMPANY, MockSupabase, USERS } from './mock-supabase';

/**
 * White-label map addresses (migration 20261229020000, worker/domains.js): our admin sets a
 * company's address in All accounts; the account lead sees "check back soon" and the DNS record
 * until the Worker finds it pointing at us, then the page says where their maps open.
 */
test('an admin sets a company’s map address and marks it live', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true });
  await db.install(USERS.admin);
  await page.goto('/#/admin');
  await page.getByTestId(`admin-pick-${COMPANY.name}`).click();
  const line = page.getByTestId('map-address-admin');
  await expect(line).toContainText('Map address: none');

  await page.getByTestId('map-address-edit').click();
  await page.getByTestId('map-address-input').fill('not an address');
  await page.getByTestId('map-address-save').click();
  await expect(page.getByText("That isn't a web address like maps.companyname.com.")).toBeVisible();

  await page.getByTestId('map-address-edit').click();
  await page.getByTestId('map-address-input').fill(' Maps.CompanyName.com ');
  await page.getByTestId('map-address-save').click();
  await expect(line).toContainText('Map address: maps.companyname.com, waiting for its DNS record');
  expect(db.branding.get(COMPANY.id)).toMatchObject({ domain: 'maps.companyname.com', domain_live: false });

  await page.getByTestId('map-address-live-toggle').click();
  await expect(line).toContainText('Map address: maps.companyname.com, live');
  expect(db.branding.get(COMPANY.id)?.domain_live).toBe(true);
});

test('without white-label there is no map address line', async ({ page }) => {
  const db = new MockSupabase(page);
  await db.install(USERS.admin);
  await page.goto('/#/admin');
  await page.getByTestId(`admin-pick-${COMPANY.name}`).click();
  await expect(page.getByTestId('white-label-status')).toBeVisible();
  await expect(page.getByTestId('map-address-admin')).toHaveCount(0);
});

test('the account lead sees "check back soon" until the address works', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true, domain: 'maps.companyname.com', domain_live: false });
  let live = false;
  let asked = 0;
  await page.route('**/api/domain-check', async (route) => {
    asked++;
    expect(route.request().postDataJSON()).toEqual({ company: COMPANY.id });
    if (live) db.branding.set(COMPANY.id, { ...db.branding.get(COMPANY.id), domain_live: true });
    await route.fulfill({ json: { success: true, domain: 'maps.companyname.com', live } });
  });
  await page.clock.install();
  await db.install(USERS.owner);
  await page.goto('/#/branding');
  const card = page.getByTestId('map-address');
  await expect(card.getByTestId('map-address-waiting')).toHaveText(
    'Check back soon. We’re setting up maps.companyname.com for your maps.',
  );
  await expect(card).toContainText('CNAME');
  await expect(card).toContainText('customers.bergeronmaps.com');
  await expect.poll(() => asked).toBeGreaterThan(0);

  // A minute later the record is in place: the page checks again and switches over.
  live = true;
  await page.clock.runFor(61_000);
  await expect(card.getByTestId('map-address-live')).toHaveText('Your maps open at https://maps.companyname.com.');
});

test('a lead with no address yet is told we set it up', async ({ page }) => {
  const db = new MockSupabase(page);
  db.branding.set(COMPANY.id, { enabled: true });
  await db.install(USERS.owner);
  await page.goto('/#/branding');
  await expect(page.getByTestId('map-address')).toContainText('Contact support and we’ll set it up.');
});
