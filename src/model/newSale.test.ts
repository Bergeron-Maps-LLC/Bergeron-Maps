import { describe, expect, it } from 'vitest';
import {
  EMPTY_SALE,
  checkoutBody,
  invoiceBody,
  invoiceSentNote,
  saleBilling,
  saleProblem,
  saleSummary,
  type SaleForm,
} from './newSale';

const SALE: SaleForm = {
  ...EMPTY_SALE,
  company: ' Company ',
  name: 'Pat Lee',
  email: 'pat@example.com',
  locations: '3',
  agreed: true,
};

describe('New sale', () => {
  it('says what is missing before either way can go', () => {
    expect(saleProblem({ ...SALE, company: '' }, 'checkout')).toBe('Enter the company name.');
    expect(saleProblem({ ...SALE, name: ' ' }, 'invoice')).toBe('Enter the contact’s name.');
    expect(saleProblem({ ...SALE, email: 'pat' }, 'invoice')).toBe('Enter the contact’s email.');
    expect(saleProblem({ ...SALE, locations: '0' }, 'invoice')).toBe('Enter how many locations.');
    expect(saleProblem({ ...SALE, locations: '2.5' }, 'invoice')).toBe('Enter how many locations.');
    expect(saleProblem(SALE, 'checkout')).toBeNull();
    expect(saleProblem(SALE, 'invoice')).toBeNull();
  });

  it('sends big orders to an invoice, and caps invoices too', () => {
    expect(saleProblem({ ...SALE, locations: '21' }, 'checkout')).toMatch(/Email an invoice for more/);
    expect(saleProblem({ ...SALE, locations: '21' }, 'invoice')).toBeNull();
    expect(saleProblem({ ...SALE, locations: '201' }, 'invoice')).toMatch(/up to 200/);
  });

  it('needs the customer to agree to the terms before paying on this device, not for an invoice', () => {
    expect(saleProblem({ ...SALE, agreed: false }, 'checkout')).toMatch(/Customer Agreement/);
    expect(saleProblem({ ...SALE, agreed: false }, 'invoice')).toBeNull();
  });

  it('prices the order the way Stripe will', () => {
    expect(saleSummary(SALE)).toBe(
      '3 locations on a 12-month term: $7,500 setup (non-refundable), then $1,500 a month starting 30 days after they pay.',
    );
    expect(saleSummary({ ...SALE, locations: 'x' })).toBe('');
  });

  it('prices and sends a 12-month term paid annually, and keeps a 6-month term monthly', () => {
    const annual: SaleForm = { ...SALE, billing: 'annual' };
    expect(saleSummary(annual)).toBe(
      '3 locations on a 12-month term: $7,500 setup (non-refundable), then $18,000 a year starting 30 days after they pay.',
    );
    expect(checkoutBody(annual).billing).toBe('annual');
    expect(invoiceBody(annual, 'r1').billing).toBe('annual');
    expect(invoiceSentNote(annual, '', null)).toMatch(/the annual charge comes 30 days after that\.$/);
    expect(saleBilling({ ...annual, term: '6' })).toBe('monthly');
    expect(checkoutBody({ ...annual, term: '6' }).billing).toBe('monthly');
  });

  it('builds the two requests from the same form', () => {
    expect(checkoutBody(SALE)).toEqual({
      company: 'Company',
      name: 'Pat Lee',
      email: 'pat@example.com',
      locations: 3,
      term: 12,
      billing: 'monthly',
      businessType: '',
      returnPath: '/get-your-map/',
      source: { source: 'in-person sale' },
      agreedToTerms: true,
    });
    expect(invoiceBody({ ...SALE, dueDays: '30', businessType: 'valet' }, 'r1')).toEqual({
      company: 'Company',
      name: 'Pat Lee',
      email: 'pat@example.com',
      locations: 3,
      term: 12,
      billing: 'monthly',
      businessType: 'valet',
      dueDays: 30,
      requestId: 'r1',
    });
  });

  it('confirms where the invoice went', () => {
    expect(invoiceSentNote(SALE, 'BM-0001', 750000)).toBe(
      'Invoice BM-0001 for $7,500 is on its way to pat@example.com, due in 14 days. The account opens as soon as it’s paid, and the monthly charge starts 30 days after that.',
    );
    expect(invoiceSentNote(SALE, '', null)).toMatch(/^The invoice is on its way/);
  });
});
