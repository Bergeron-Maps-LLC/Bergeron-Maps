import { describe, expect, it, vi } from 'vitest';
// Paying a 12-month term annually (Kegan, 2027-01-01): every Worker path that charges, bills or
// emails about the recurring fee, checked for a customer who pays once a year.
// prettier-ignore
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { checkout, checkoutOptions, readOrder, describeEvent } from '../../worker/stripe.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { readBilling, planPrice, paysAnnually } from '../../worker/orders.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { addLocations, readSubscription, combineBilling } from '../../worker/billing.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { readInvoice, invoiceSubscriptionForm, startMonthly } from '../../worker/invoices.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { termOf, annualInvoiceTermText, addTermToInvoice, termNoticeFor, addMonths } from '../../worker/term.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { welcomeMessage, moreLocationsMessage } from '../../worker/welcome.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { reminderFor } from '../../worker/grace.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { readQuote, quoteLines, quote } from '../../worker/quote.js';
// @ts-expect-error plain JS module run by the Cloudflare Worker
import { abandonedReminder } from '../../worker/abandoned.js';
import { customerLanguage } from '../i18n/customerEmails';

type Call = [string, RequestInit];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const DAY = 86_400;
const at = (iso: string) => Date.parse(iso) / 1000;
const FIRST_PAYMENT = at('2027-06-09T15:00:00Z');

const env = {
  STRIPE_SECRET_KEY: 'rk_test_abc',
  STRIPE_SETUP_PRICE: 'price_setup',
  STRIPE_MONTHLY_PRICE: 'price_monthly',
  STRIPE_ANNUAL_PRICE: 'price_annual',
  RESEND_API_KEY: 're_test',
  SUPABASE_URL: 'https://db.example',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_abc',
};

/** A subscription that pays `amount` cents per location each `interval`, for 2 locations. */
const sub = (interval = 'year', amount = 600000, extra: Record<string, unknown> = {}) => ({
  id: 'sub_1',
  status: 'active',
  start_date: FIRST_PAYMENT - 30 * DAY,
  trial_end: FIRST_PAYMENT,
  metadata: {
    company: 'Company',
    term_months: '12',
    locations: '2',
    billing: interval === 'year' ? 'annual' : 'monthly',
  },
  customer: { email: 'lead@example.com', name: 'Company' },
  items: {
    data: [
      {
        quantity: 2,
        price: { unit_amount: amount, currency: 'usd', recurring: { interval } },
        current_period_end: addMonths(FIRST_PAYMENT, interval === 'year' ? 12 : 1),
      },
    ],
  },
  ...extra,
});

describe('how a buyer may pay', () => {
  it('pays monthly unless they ask to pay annually, and only a 12-month term may', () => {
    expect(readBilling(undefined, 12)).toBe('monthly');
    expect(readBilling('', 6)).toBe('monthly');
    expect(readBilling('annual', 12)).toBe('annual');
    expect(readBilling('annual', 6)).toBe('Paying annually is for 12-month terms');
    expect(readBilling('weekly', 12)).toBe('Choose to pay monthly or annually');
  });
  it('picks the yearly or the monthly price, and knows a yearly subscription', () => {
    expect(planPrice(env, 'annual')).toBe('price_annual');
    expect(planPrice(env, 'monthly')).toBe('price_monthly');
    expect(planPrice({ ...env, STRIPE_ANNUAL_PRICE: ' \n' }, 'annual')).toBe('');
    expect(paysAnnually(sub())).toBe(true);
    expect(paysAnnually(sub('month', 50000))).toBe(false);
    expect(paysAnnually(null)).toBe(false);
  });
});

describe('the purchase page and POST /api/checkout', () => {
  const buyer = { company: 'Company', name: 'Pat Lee', email: 'pat@example.com', locations: 3, agreedToTerms: true };
  const post = (body: unknown) =>
    new Request('https://bergeronmaps.com/api/checkout', {
      method: 'POST',
      headers: { origin: 'https://bergeronmaps.com', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const stripe = () =>
    vi.fn(async (url: string) =>
      url.includes('/v1/customers?')
        ? json({ data: [] })
        : json({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }),
    );
  const sessionForm = (send: ReturnType<typeof stripe>) => {
    const call = (send.mock.calls as unknown as Call[]).find(([u]) => u.endsWith('/checkout/sessions'));
    return new URLSearchParams(String(call?.[1].body));
  };

  it('offers paying annually only once the yearly price is set', async () => {
    const get = new Request('https://bergeronmaps.com/api/checkout-options');
    expect(await checkoutOptions(get, env).json()).toEqual({ success: true, annual: true });
    expect(await checkoutOptions(get, { ...env, STRIPE_ANNUAL_PRICE: '' }).json()).toEqual({
      success: true,
      annual: false,
    });
    expect(await checkoutOptions(get, { ...env, STRIPE_ANNUAL_PRICE: 'prod_123' }).json()).toEqual({
      success: true,
      annual: false,
    });
  });

  it('charges the setup fee today and the yearly fee 30 days later, and says so above the Pay button', async () => {
    const send = stripe();
    const res = await checkout(post({ ...buyer, term: 12, billing: 'annual' }), env, send);
    expect(res.status).toBe(200);
    const form = sessionForm(send);
    expect(form.get('line_items[0][price]')).toBe('price_setup');
    expect(form.get('line_items[1][price]')).toBe('price_annual');
    expect(form.get('line_items[1][quantity]')).toBe('3');
    expect(form.get('subscription_data[trial_period_days]')).toBe('30');
    expect(form.get('metadata[billing]')).toBe('annual');
    expect(form.get('subscription_data[metadata][billing]')).toBe('annual');
    expect(form.get('custom_text[submit][message]')).toMatch(
      /^12-month term, paid annually, .*The annual fee is charged 30 days from today, and again each year the term renews\.$/,
    );
  });

  it('keeps monthly orders on the monthly price, and records how each order pays', async () => {
    const send = stripe();
    await checkout(post({ ...buyer, term: 6 }), env, send);
    expect(sessionForm(send).get('line_items[1][price]')).toBe('price_monthly');
    expect(sessionForm(send).get('metadata[billing]')).toBe('monthly');
  });

  it('refuses paying annually on a 6-month term, or before the yearly price is set, without a Checkout page', async () => {
    const send = stripe();
    const six = await checkout(post({ ...buyer, term: 6, billing: 'annual' }), env, send);
    expect(six.status).toBe(400);
    expect((await six.json()).error).toBe('Paying annually is for 12-month terms');
    const unset = await checkout(
      post({ ...buyer, term: 12, billing: 'annual' }),
      { ...env, STRIPE_ANNUAL_PRICE: '' },
      send,
    );
    expect(unset.status).toBe(503);
    expect((await unset.json()).error).toMatch(/^Not set up: STRIPE_ANNUAL_PRICE/);
    expect(send).not.toHaveBeenCalled();
    expect(readOrder({ ...buyer, billing: 'annual' }).billing).toBe('annual');
  });

  it('tells the team how a new order pays', () => {
    const note = describeEvent({
      type: 'checkout.session.completed',
      data: {
        object: { payment_status: 'paid', metadata: { company: 'Company', term_months: '12', billing: 'annual' } },
      },
    });
    expect(note.rows).toContainEqual(['Term', '12 months, paid annually']);
  });
});

describe('the Billing page', () => {
  it('reads a yearly plan apart from a monthly one, and adds both up', () => {
    const yearly = readSubscription(sub());
    expect(yearly).toMatchObject({ monthly: 0, eachMonthly: null, yearly: 1200000, eachYearly: 600000, locations: 2 });
    const both = combineBilling([sub(), sub('month', 50000)]);
    expect(both).toMatchObject({ monthly: 100000, yearly: 1200000, locations: 4 });
  });

  it('opens Checkout for more locations on the yearly price when the company pays annually', async () => {
    const send = vi.fn(async (url: string) => {
      if (url.endsWith('/auth/v1/user')) return json({ id: 'user-1' });
      if (url.includes('/rest/v1/memberships')) return json([{ user_id: 'user-1' }]);
      if (url.includes('/rest/v1/companies'))
        return json([
          {
            name: 'Company',
            stripe_customer_id: 'cus_1',
            stripe_subscription_id: 'sub_1',
            contract_term_months: 12,
            paused_at: null,
          },
        ]);
      if (url.includes('/v1/subscriptions/sub_1')) return json(sub());
      if (url.endsWith('/v1/checkout/sessions')) return json({ url: 'https://checkout.stripe.com/c/pay/cs_more' });
      return json({}, 404);
    });
    const req = new Request('https://bergeronmaps.com/api/add-locations', {
      method: 'POST',
      headers: { origin: 'https://bergeronmaps.com', authorization: 'Bearer t' },
      body: JSON.stringify({ company: '11111111-1111-1111-1111-111111111111', locations: 2 }),
    });
    const res = await addLocations(req, env, send);
    expect(res.status).toBe(200);
    const call = (send.mock.calls as unknown as Call[]).find(([u]) => u.endsWith('/checkout/sessions'));
    const form = new URLSearchParams(String(call?.[1].body));
    expect(form.get('line_items[1][price]')).toBe('price_annual');
    expect(form.get('metadata[billing]')).toBe('annual');
    expect(form.get('custom_text[submit][message]')).toMatch(/annual fee is charged 30 days from today/);
  });
});

describe('an invoice from New sale', () => {
  const order = { company: 'Company', name: 'Pat Lee', email: 'pat@example.com', locations: 3, term: 12, dueDays: 14 };
  it('carries the yearly price and says "paid annually" on the invoice', () => {
    const read = readInvoice({ ...order, billing: 'annual' });
    expect(read.billing).toBe('annual');
    expect(readInvoice({ ...order, term: 6, billing: 'annual' })).toBe('Paying annually is for 12-month terms');
    const f = invoiceSubscriptionForm({
      customer: 'cus_1',
      setupPrice: 'price_setup',
      recurringPrice: 'price_annual',
      order: read,
      existing: null,
    });
    expect(f.get('items[0][price]')).toBe('price_annual');
    expect(f.get('metadata[billing]')).toBe('annual');
    expect(f.get('description')).toMatch(/12-month term paid annually that renews automatically/);
  });
  it('names the first annual charge in the order email', async () => {
    const send = vi.fn(async () => json({}));
    const line = await startMonthly(env, send, { subscription: 'sub_1', paidAt: FIRST_PAYMENT, annual: true });
    expect(line).toMatch(/^First annual charge .*, then automatic$/);
  });
});

describe('the term on a yearly invoice and in the term emails', () => {
  it('gives the dates the year pays for, and the notice date', () => {
    const text = annualInvoiceTermText(termOf(sub(), FIRST_PAYMENT));
    expect(text.fields).toEqual([
      ['Term', 'June 9, 2027 to June 9, 2028'],
      ['Term ends', 'June 9, 2028'],
    ]);
    expect(text.description).toBe(
      'This pays for your 12-month term, June 9, 2027 to June 9, 2028. It renews automatically for another 12 months unless you tell us by May 10, 2028. To tell us, email support@bergeronmaps.com.',
    );
    const stopping = annualInvoiceTermText(
      termOf(sub('year', 600000, { cancel_at: at('2028-06-09T15:00:00Z') }), FIRST_PAYMENT),
    );
    expect(stopping.fields[1]).toEqual(['Service ends', 'June 9, 2028']);
  });
  it('writes the second year on the renewal invoice, not "month 12"', async () => {
    const renewal = addMonths(FIRST_PAYMENT, 12);
    const invoice = {
      id: 'in_2',
      status: 'draft',
      billing_reason: 'subscription_cycle',
      parent: { subscription_details: { subscription: 'sub_1' } },
      lines: { data: [{ period: { start: renewal, end: addMonths(FIRST_PAYMENT, 24) } }] },
    };
    const send = vi.fn(async (url: string) => json(url.includes('/subscriptions/sub_1') ? sub() : {}));
    expect(await addTermToInvoice(env, send, invoice)).toBe(true);
    const form = new URLSearchParams(String((send.mock.calls as unknown as Call[])[1][1].body));
    expect(form.get('custom_fields[0][value]')).toBe('June 9, 2028 to June 9, 2029');
  });
  it('quotes the yearly price in the reminders and says the renewal invoice has the dates', () => {
    const ends = addMonths(FIRST_PAYMENT, 12);
    const heads = termNoticeFor(sub(), (ends - 60 * DAY) * 1000);
    expect(heads.message.html).toContain('$12,000.00 a year');
    const renewed = termNoticeFor(sub(), (ends + 60) * 1000);
    expect(renewed.message.html).toContain('Your annual invoice shows the dates of the new term.');
    expect(renewed.message.html).not.toContain('Each monthly invoice');
  });
});

describe('customer emails for a customer who pays annually', () => {
  it('says "paid annually" and "Annual fee" in the welcome and new-location emails', () => {
    const base = {
      name: 'Pat Lee',
      company: 'Company',
      email: 'pat@example.com',
      locations: 2,
      link: '',
      appUrl: 'https://bergeronmaps.com/app/',
    };
    const welcome = welcomeMessage({ ...base, term: 12, annual: true });
    expect(welcome.html).toContain('12 months, paid annually');
    expect(welcome.html).toContain('Annual fee');
    expect(welcomeMessage({ ...base, term: 12 }).html).toContain('12 months, paid monthly');
    expect(moreLocationsMessage({ ...base, annual: true, lang: 'es' }).html).toContain('Cuota anual');
  });
  it('calls an overdue yearly payment the annual payment', () => {
    const overdue = sub('year', 600000, {
      status: 'past_due',
      latest_invoice: {
        status: 'open',
        amount_remaining: 1200000,
        currency: 'usd',
        created: FIRST_PAYMENT,
        hosted_invoice_url: 'https://pay',
      },
    });
    const mail = reminderFor(overdue, FIRST_PAYMENT * 1000);
    expect(mail.html).toContain('We could not collect the annual payment of $12,000.00');
  });
  it('quotes a year of service for an annual quote, and reopens the order paid annually', async () => {
    const q = readQuote({ locations: 2, term: 12, site: 'valet', email: 'pat@example.com', billing: 'annual' });
    expect(q.annual).toBe(true);
    expect(
      readQuote({ locations: 2, term: 6, site: 'valet', email: 'pat@example.com', billing: 'annual' }).annual,
    ).toBe(false);
    expect(quoteLines(q)[1]).toEqual(['Annual service', '$12,000 a year, starting 30 days after setup is paid']);
    expect(quoteLines(q, customerLanguage('fr'))[1][0]).toBe('Service annuel');
    const send = vi.fn(async () => json({ id: 'e_1' }));
    const req = new Request('https://bergeronmaps.com/api/quote', {
      method: 'POST',
      headers: { origin: 'https://bergeronmaps.com' },
      body: JSON.stringify({ locations: 2, term: 12, site: 'valet', email: 'pat@example.com', billing: 'annual' }),
    });
    expect((await quote(req, { RESEND_API_KEY: 're_test' }, send)).status).toBe(200);
    const mail = JSON.parse(String((send.mock.calls as unknown as Call[])[0][1].body));
    expect(mail.html).toContain('/get-your-map/?n=2&amp;term=12&amp;site=valet&amp;pay=annual');
  });
  it('reopens an unfinished annual order paid annually', () => {
    const r = abandonedReminder({
      status: 'expired',
      payment_status: 'unpaid',
      customer: null,
      customer_email: 'pat@example.com',
      metadata: { source: 'get-your-map-now', order_kind: 'new', locations: '2', term_months: '12', billing: 'annual' },
    });
    expect(r.link).toBe('https://bergeronmaps.com/get-your-map/?n=2&term=12&pay=annual');
  });
});
