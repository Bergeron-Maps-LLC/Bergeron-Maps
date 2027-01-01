import { tn, tr } from '../i18n/appText';
import { appDate, appLocale } from '../i18n/dates';
/**
 * What the Billing page says about a company's plan, from the facts worker/billing.js reads off
 * its Stripe subscription. Kept here, not in the page, so every wording has a test.
 */
export interface BillingFacts {
  /** Stripe's subscription status: trialing, active, past_due, unpaid, canceled, … */
  status: string;
  locations: number;
  /** Cents a month for one location, when Stripe gives a single price. */
  eachMonthly: number | null;
  /** Cents a month for the whole company, from monthly prices. */
  monthly: number;
  /** Cents a year for one location, when the company pays annually. */
  eachYearly: number | null;
  /** Cents a year for the whole company, from yearly prices (a company that pays annually). */
  yearly: number;
  currency: string;
  /** Unix seconds. The end of the free first month, while it lasts. */
  trialEnds: number | null;
  /** Unix seconds. The next payment. */
  next: number | null;
  /** Unix seconds. The plan stops (or stopped) on this day. */
  ends: number | null;
}

export interface BillingRow {
  label: string;
  value: string;
}

/** How sure the page is that everything is fine: a quiet note, or one that asks for the card. */
export type BillingTone = 'ok' | 'attention';

export function money(cents: number, currency = 'usd'): string {
  return new Intl.NumberFormat(appLocale(), {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: cents % 100 ? 2 : 0,
  }).format(cents / 100);
}

export function day(seconds: number): string {
  return appDate(seconds * 1000, { month: 'long', day: 'numeric', year: 'numeric' });
}

/** One sentence on where the plan stands, and whether it needs the account lead. */
export function billingStatus(b: BillingFacts): { text: string; tone: BillingTone } {
  if (b.status === 'canceled' || b.status === 'incomplete_expired')
    return {
      text: b.ends ? tr('Your plan ended on {day}.', { day: day(b.ends) }) : tr('Your plan has ended.'),
      tone: 'attention',
    };
  if (b.status === 'past_due')
    return {
      text: tr('Your last payment didn’t go through. Update your card so your maps stay on.'),
      tone: 'attention',
    };
  if (b.status === 'unpaid')
    return {
      text: tr('Your maps are paused until the payment goes through. Update your card to turn them back on.'),
      tone: 'attention',
    };
  if (b.status === 'incomplete') return { text: tr('Your first payment is still being processed.'), tone: 'ok' };
  if (b.ends) return { text: tr('Your plan is cancelled and ends on {day}.', { day: day(b.ends) }), tone: 'attention' };
  if (b.status === 'trialing' && b.trialEnds)
    return {
      text: paysAnnually(b)
        ? tr('Your first month is free. Your first annual payment is on {day}.', { day: day(b.trialEnds) })
        : tr('Your first month is free. Monthly payments start on {day}.', { day: day(b.trialEnds) }),
      tone: 'ok',
    };
  return { text: tr('Your plan is active and paid up.'), tone: 'ok' };
}

/** True when the company pays annually only (yearly prices, no monthly ones). */
export function paysAnnually(b: BillingFacts): boolean {
  return b.yearly > 0 && !b.monthly;
}

/** The plan in a few labelled lines. */
export function billingRows(b: BillingFacts): BillingRow[] {
  const sites = tn(b.locations, '{n} location', '{n} locations');
  const annual = paysAnnually(b);
  const each = annual ? b.eachYearly : b.eachMonthly;
  const rows: BillingRow[] = [
    {
      label: tr('Plan'),
      value:
        each !== null && b.locations > 1
          ? annual
            ? tr('{locations}, {price} a year each', { locations: sites, price: money(each, b.currency) })
            : tr('{locations}, {price} a month each', { locations: sites, price: money(each, b.currency) })
          : sites,
    },
  ];
  // Usually one or the other; both show when the team has moved some locations to another way of paying.
  if (b.monthly || !annual) rows.push({ label: tr('Monthly total'), value: money(b.monthly, b.currency) });
  if (b.yearly > 0) rows.push({ label: tr('Annual total'), value: money(b.yearly, b.currency) });
  if (b.next) rows.push({ label: tr('Next payment'), value: day(b.next) });
  else if (b.ends) rows.push({ label: tr('Ends'), value: day(b.ends) });
  return rows;
}

/**
 * The customer's page in the Stripe Dashboard, where an admin cancels their subscriptions before
 * deleting the company. Stripe opens test-mode customers from the same address once the
 * Dashboard is switched to the sandbox.
 */
export function stripeCustomerUrl(customerId: string): string {
  return `https://dashboard.stripe.com/customers/${encodeURIComponent(customerId)}`;
}

/** Delete Company may go ahead: the name is typed, and a paid company's Stripe billing is cancelled first. */
export function canDeleteCompany(typed: string, name: string, paid: boolean, cancelledInStripe: boolean): boolean {
  return typed.trim() === name && (!paid || cancelledInStripe);
}

/**
 * Prices for more locations bought on the Billing page, in cents: the same as the purchase page
 * (site/get-your-map/page.js) and the Stripe prices behind both. Stripe's own page shows the
 * final amounts before anyone pays; these only describe them.
 */
export const SETUP_FEE_CENTS = 250000;
export const MONTHLY_FEE_CENTS = 50000;
/** Paying annually: 12 monthly fees in one charge a year, no discount (BILLING in worker/orders.js). */
export const YEARLY_FEE_CENTS = MONTHLY_FEE_CENTS * 12;
/** The most locations one purchase from the Billing page may add (MAX_LOCATIONS in worker/orders.js). */
export const MAX_MORE_LOCATIONS = 20;

/** Reads the number typed for more locations: a whole number from 1 to MAX_MORE_LOCATIONS, or null. */
export function readMoreLocations(text: string): number | null {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= 1 && n <= MAX_MORE_LOCATIONS ? n : null;
}

/**
 * What buying `n` more locations costs, in one sentence. The monthly fee starts 30 days later; a
 * company that pays annually (`annual`) pays the new locations' yearly fee on that day instead.
 */
export function moreLocationsSummary(n: number, now = Date.now(), annual = false): string {
  const starts = day(Math.floor(now / 1000) + 30 * 86400);
  if (annual)
    return tn(
      n,
      '{n} more location: {setup} today for setup (non-refundable), then {yearly} a year from {starts}.',
      '{n} more locations: {setup} today for setup (non-refundable), then {yearly} a year from {starts}.',
      { setup: money(n * SETUP_FEE_CENTS), yearly: money(n * YEARLY_FEE_CENTS), starts },
    );
  return tn(
    n,
    '{n} more location: {setup} today for setup (non-refundable), then {monthly} a month from {starts}.',
    '{n} more locations: {setup} today for setup (non-refundable), then {monthly} a month from {starts}.',
    { setup: money(n * SETUP_FEE_CENTS), monthly: money(n * MONTHLY_FEE_CENTS), starts },
  );
}

/** The note after Stripe brings the account lead back from paying for more locations (?added=N). */
export function addedNote(added: string | null): string | null {
  const n = added === null ? null : readMoreLocations(added);
  if (n === null) return null;
  return tn(
    n,
    'Payment received. Room for {n} more location is added within a minute: open Sites and people to add it by name.',
    'Payment received. Room for {n} more locations is added within a minute: open Sites and people to add them by name.',
  );
}
