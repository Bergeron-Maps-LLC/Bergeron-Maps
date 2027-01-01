// What goes on a Stripe Checkout page for an order, shared by the purchase page (POST /api/checkout
// in stripe.js) and the app's Billing page, where the account lead buys more locations
// (POST /api/add-locations in billing.js). Both sell the same thing: the setup fee per location
// today and the monthly fee per location starting 30 days later, or, for a buyer who pays
// annually, the yearly fee per location on that same day.

import { stripeCall } from './stripe-api.js';

// Kegan's rule: the monthly fee starts 30 days after the setup payment.
export const MONTHLY_STARTS_AFTER_DAYS = 30;
// The Customer Agreement (the MSA, site/src/legal/customer-agreement.html) the buyer ticks "I agree" to,
// by version. Saved on the Stripe order so we can show which version each customer accepted; change it
// whenever that page changes.
export const TERMS_VERSION = 'msa-2026-12-28-draft';
/**
 * The documents the buyer ticks one by one on the purchase page's Agreements step
 * (site/get-your-map/index.html, the agreement boxes use these keys), with the version each was at.
 * The DPA and SLA are Exhibits C and B of the Customer Agreement, so they share its version
 * (Kegan and Alex, 2026-12-29: only these three).
 * Change a version whenever that document's text changes.
 */
export const AGREEMENTS = {
  msa: TERMS_VERSION,
  dpa: TERMS_VERSION,
  sla: TERMS_VERSION,
};

/**
 * The buyer's ticks from the Agreements step, as one line for the Stripe order ("msa msa-2026-12-28-draft,
 * dpa ..., sla ..."), or null when any document is missing or a key is not one of ours.
 */
export function readAgreements(value) {
  if (!Array.isArray(value)) return null;
  const keys = new Set(value.map((k) => String(k)));
  const all = Object.keys(AGREEMENTS);
  if (keys.size !== all.length || !all.every((k) => keys.has(k))) return null;
  return all.map((k) => `${k} ${AGREEMENTS[k]}`).join(', ');
}
/**
 * How a buyer pays for the term (Kegan, 2027-01-01, "Pay annually"): every month, or once a year.
 * Paying annually is for 12-month terms only and costs exactly 12 monthly fees (no discount: Kegan's
 * rule). The yearly charge comes on the day the first monthly one would have, 30 days after setup,
 * and again each time the term renews. It needs the STRIPE_ANNUAL_PRICE secret; until that is set,
 * the purchase page doesn't offer it (GET /api/checkout-options).
 */
export const BILLING = ['monthly', 'annual'];

/** The way to pay asked for, 'monthly' when none was, or an error message to show. */
export function readBilling(value, term) {
  const billing = value == null || value === '' ? 'monthly' : String(value);
  if (!BILLING.includes(billing)) return 'Choose to pay monthly or annually';
  if (billing === 'annual' && term !== 12) return 'Paying annually is for 12-month terms';
  return billing;
}

/** The Stripe price for the recurring fee, by way of paying, or '' when that secret is empty. */
export function planPrice(env, billing) {
  return ((billing === 'annual' ? env.STRIPE_ANNUAL_PRICE : env.STRIPE_MONTHLY_PRICE) || '').trim();
}

/** True when a Stripe subscription charges once a year (its recurring price is yearly). */
export function paysAnnually(subscription) {
  return (subscription?.items?.data || []).some((i) => i.price?.recurring?.interval === 'year');
}

// Bigger orders go through a conversation first (the assisted path in the sales plan).
export const MAX_LOCATIONS = 20;
// Tags these Checkout pages in the Stripe Dashboard so this flow can be told apart from others.
const INTEGRATION_ID = 'get-your-map-now-qmwvhtrk';

/** The business types on the purchase page (site/get-your-map/page.js KINDS), by their key. */
export const BUSINESS_TYPES = { valet: 'Valet', dealership: 'Dealership', school: 'School', warehouse: 'Warehouse', office: 'Other' };

/** The business type key the buyer picked, or '' when it isn't one of ours. */
export function readBusinessType(value) {
  const key = String(value ?? '').trim().toLowerCase();
  return Object.hasOwn(BUSINESS_TYPES, key) ? key : '';
}

/**
 * Where the buyer came from, as one short line for the order email and the company record:
 * campaign tags from an ad link (utm_source, utm_medium, utm_campaign), the site that sent them,
 * and the first page they opened on bergeronmaps.com. The site keeps these for the visit only
 * (sessionStorage 'bm-source', written by site/nav.js and site/get-your-map/page.js). Answers '' when nothing is known. Stripe metadata values may be 500 characters.
 */
export function readLeadSource(value) {
  if (!value || typeof value !== 'object') return '';
  const clean = (k, max = 80) => String(value[k] ?? '').replace(/[\r\n\t]+/g, ' ').replace(/[^\w .,:/@+-]/g, '').trim().slice(0, max);
  const tags = ['source', 'medium', 'campaign'].map((k) => clean(k)).filter(Boolean);
  const parts = [];
  if (tags.length) parts.push(`campaign: ${tags.join(', ')}`);
  const ref = clean('referrer');
  if (ref) parts.push(`came from ${ref}`);
  else if (!tags.length && value.direct) parts.push('direct visit');
  const landing = clean('landing', 120);
  if (landing) parts.push(`first page ${landing}`);
  return parts.join('; ').slice(0, 300);
}

/** The Stripe customer that already uses this email, if any (a repeat buyer). */
export async function findCustomerByEmail(env, send, email) {
  const found = await stripeCall(env, send, 'GET', `/customers?email=${encodeURIComponent(email)}&limit=1`);
  return found?.data?.[0]?.id || null;
}

/**
 * The Checkout form for `locations` locations. `customer` (an existing Stripe customer) or `email`
 * (a new one) says who pays; `recurringPrice` is the monthly or the yearly price (planPrice);
 * `facts` are copied onto the Checkout page and the subscription, so either can be traced back;
 * `note` is the line shown above the Pay button.
 */
export function checkoutForm({ setupPrice, recurringPrice, locations, customer, email, facts, note, successUrl, cancelUrl }) {
  const form = new URLSearchParams({
    mode: 'subscription',
    'line_items[0][price]': setupPrice,
    'line_items[0][quantity]': String(locations),
    'line_items[1][price]': recurringPrice,
    'line_items[1][quantity]': String(locations),
    // The monthly (or yearly) price waits 30 days; the one-time setup price is charged today.
    'subscription_data[trial_period_days]': String(MONTHLY_STARTS_AFTER_DAYS),
    billing_address_collection: 'required',
    'phone_number_collection[enabled]': 'true',
    'tax_id_collection[enabled]': 'true',
    'custom_text[submit][message]': note,
    success_url: successUrl,
    cancel_url: cancelUrl,
    integration_identifier: INTEGRATION_ID,
    // Managed Payments (Stripe as reseller, for an extra fee) is on by default for new Stripe
    // accounts and refuses custom_text. Bergeron Maps sells directly, so it stays off.
    'managed_payments[enabled]': 'false',
  });
  if (customer) {
    form.set('customer', customer);
    // Stripe needs these to collect a tax ID and billing address for a customer it already has.
    form.set('customer_update[name]', 'auto');
    form.set('customer_update[address]', 'auto');
  } else {
    form.set('customer_email', email);
  }
  for (const [k, v] of Object.entries(facts)) {
    if (v === '' || v == null) continue;
    form.set(`metadata[${k}]`, v);
    form.set(`subscription_data[metadata][${k}]`, v);
  }
  return form;
}
