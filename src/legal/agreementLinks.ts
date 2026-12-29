/**
 * The agreements a customer accepts when they buy (Kegan and Alex, 2026-12-29: the MSA, DPA and SLA).
 * The DPA and SLA are Exhibits C and B of the Customer Agreement page, so they link to its headings.
 * The same three, in the same order, as the purchase page's Agreements step. Shown on the Billing page and at the end of the welcome and new-location emails (worker/emailParts.js),
 * so the customer can find them again. Their titles stay in English: the documents are English only.
 */
export const AGREEMENT_LINKS: readonly { key: 'msa' | 'dpa' | 'sla'; title: string; href: string }[] = [
  { key: 'msa', title: 'Customer Agreement (MSA)', href: 'https://bergeronmaps.com/customer-agreement/' },
  {
    key: 'dpa',
    title: 'Data processing schedule (DPA)',
    href: 'https://bergeronmaps.com/customer-agreement/#exhibit-c',
  },
  {
    key: 'sla',
    title: 'Support and service level schedule (SLA)',
    href: 'https://bergeronmaps.com/customer-agreement/#exhibit-b',
  },
];
