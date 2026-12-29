/**
 * The address every link the app hands out starts with (map links, site links, QR codes, the
 * access email's link): the app's own address, or a white-label company's map address
 * (https://maps.companyname.com/app/) once it is live, whichever address the link is made on.
 * cloud/BrandScope.tsx sets it for the company being shown.
 */
let companyAddress: string | null = null;

export function setLinkDomain(domain: string | null) {
  companyAddress = domain ? `https://${domain}/app/` : null;
}

export const linkBase = () => companyAddress ?? `${window.location.origin}${window.location.pathname}`;
