# Hosting on Cloudflare

bergeronmaps.com (the marketing site at the root and the app under `/app/`) moves from GitHub Pages to
Cloudflare. Supabase stays the database and sign-in service. Why, and the costs: the hosting plan doc
from 2026-11-24.

How it works:

- `scripts/build-deploy.sh --cloudflare` builds everything into `_site/` (same build GitHub Pages used).
  It stops if the result holds a source map (`scripts/check-no-source-maps.sh`), because a source map would
  publish our readable source code. `npm run build`, which CI runs, has the same check.
- `wrangler.jsonc` describes a Cloudflare Worker that only serves those files. Unknown addresses get the
  site's `404.html` with a real 404 status; `/app` redirects to `/app/`.
- `deploy/cloudflare/_headers` adds security headers (HTTPS only, no framing by other sites, no camera,
  microphone or payment access) and long caching for the app's hashed files.
- `.github/workflows/cloudflare.yml` deploys `main` on every merge, and gives every pull request its own
  preview address (`pr-<number>-bergeron-maps.<account>.workers.dev`). A preview runs unmerged code with the
  live Worker's secrets, so it serves pages only: every `/api/` route there answers 403 (`API_HOST` in
  `worker/shared.js`); try payments and emails on localhost or after merging. Until the two secrets below exist it
  skips itself with a note, so checks stay green. After each deploy, `scripts/check-deploy.sh` checks the
  live copy: pages answer, unknown pages are 404s, `/app` redirects, and the headers are on.

The address, links, saved sign-ins and maps saved in a browser stay the same, because the site stays on
bergeronmaps.com.

## Steps for Kegan

### A. Before the switch (nothing changes for visitors)

1. **Supabase on Pro.** supabase.com → the organization → **Billing**. If the plan says Free, change it to
   Pro ($25 a month). Free has no backups and pauses after a quiet week.
2. **Cloudflare account.** Sign up at dash.cloudflare.com with the company email. Free plan.
3. **Account ID.** Cloudflare dashboard → **Workers & Pages**. The **Account ID** is in the right-hand
   column. Copy it.
4. **API token.** Top-right profile icon → **My Profile → API Tokens → Create Token** → template
   **Edit Cloudflare Workers** → **Use template**. Under Account Resources pick your account; under Zone
   Resources pick **All zones** → **Continue to summary → Create Token**. Copy the token (it is shown once).
5. **Give both to GitHub.** github.com/Bergeron-Maps-LLC/Bergeron-Maps → **Settings → Secrets and variables →
   Actions → New repository secret**:
   - `CLOUDFLARE_API_TOKEN` = the token
   - `CLOUDFLARE_ACCOUNT_ID` = the account ID
6. **First deploy.** **Actions → Deploy to Cloudflare → Run workflow** (branch `main`). When it is green,
   the site is live at the test address shown at the end of the deploy log
   (`https://bergeron-maps.<something>.workers.dev`). Tell Claude the address so it can be checked.
7. **Let sign-in links work on the test address.** Supabase dashboard → **Authentication → URL
   Configuration → Redirect URLs → Add URL**: `https://*-bergeron-maps.*.workers.dev/**` and
   `https://bergeron-maps.*.workers.dev/**`. Leave **Site URL** as `https://bergeronmaps.com/app/`.

### B. Move the domain's DNS to Cloudflare (visitors still reach GitHub Pages)

8. Cloudflare dashboard → **Add a domain** → `bergeronmaps.com` → Free plan. Cloudflare copies the
   current DNS records. Check that the list includes the **MX** records (`fwd1.porkbun.com`,
   `fwd2.porkbun.com`) and the **TXT** record starting `v=spf1`: they carry the company email forwarding.
   Add any that are missing by hand, copied from Porkbun's DNS page.
9. **SSL/TLS → Overview**: set the mode to **Full (strict)**.
10. Cloudflare shows two nameservers. Porkbun → **Domain Management** → bergeronmaps.com →
    **Authoritative Nameservers → Edit**, replace Porkbun's with Cloudflare's two, save. Cloudflare emails
    you when it is active (minutes to a few hours). The site keeps coming from GitHub Pages meanwhile.

### C. Switch (pick a quiet evening; about 10 minutes)

11. Cloudflare → bergeronmaps.com → **DNS → Records**: delete the four **A** records, the **AAAA**
    records for `bergeronmaps.com`, and the **CNAME** for `www` (the GitHub Pages ones). Leave MX and TXT.
12. **Workers & Pages → bergeron-maps → Settings → Domains & Routes → Add → Custom domain**:
    `bergeronmaps.com`. Then again for `www.bergeronmaps.com`.
13. **Rules → Redirect Rules → Create rule → template "Redirect from WWW to root"** → Deploy.
14. Tell Claude. It checks every page, sign-in, saving, publishing and public links on bergeronmaps.com.
    The two custom domains are also listed under `routes` in `wrangler.jsonc`, so later deploys keep them,
    and every deploy from `main` runs `scripts/check-deploy.sh` against bergeronmaps.com.

Undo during steps 11 to 14: remove the custom domains from the Worker and add back the GitHub Pages
records from `docs/DOMAIN.md`.

### D. After a week with no problems

15. github.com/Bergeron-Maps-LLC/Bergeron-Maps → **Settings → Pages** → unpublish. Done 2026-12-02, and
    `.github/workflows/pages.yml` was removed. Old `keganberg.github.io/Bergeron-Maps/` links stop redirecting at that
    point; bergeronmaps.com links are unaffected.

## Company map addresses (white-label)

A white-label company's maps can open on its own address, such as `maps.companyname.com`
(K-14). Cloudflare for SaaS serves our Worker on that address; the Worker only ever shows the app
there and sends any other page to `/app/` (`worker/index.js`).

### One-time setup (Kegan, Cloudflare dashboard, zone bergeronmaps.com)

1. **Billing:** Cloudflare for SaaS needs a card on file. The first 100 company addresses are free,
   then $0.10 each a month (Cloudflare's SSL for SaaS pricing).
2. **DNS:** add a record `AAAA customers` with the value `100::`, Proxied. This is the address every
   company's record points at; it never needs a real server because the Worker answers it.
3. **SSL/TLS, Custom Hostnames:** set the fallback origin to `customers.bergeronmaps.com` and wait
   until it shows Active.
4. **Deploy:** the next deploy adds the Worker route `*/*` on the zone (wrangler.jsonc). Only proxied
   (orange cloud) records reach it; DNS-only records such as mail aren't affected.

### For each company (our team)

1. All accounts, pick the company, white-label on, **Set address**: type `maps.companyname.com`.
   Their Branding page now says "Check back soon" and shows the record below.
2. **Cloudflare, SSL/TLS, Custom Hostnames, Add custom hostname:** `maps.companyname.com`,
   certificate validation by HTTP (the default). Cloudflare issues the certificate once the record
   below is in place.
3. **Their DNS** (whoever has access: their IT team, or us with their login): add
   `CNAME maps` pointing to `customers.bergeronmaps.com`. If their DNS is on Cloudflare too, the
   record must be DNS only (grey cloud).
4. **Supabase, Authentication, URL Configuration, Redirect URLs:** add
   `https://maps.companyname.com/app/**` so sign-in links can return there.
   **Cloudflare, Turnstile, the `Sign-in` widget, Hostnames:** add `maps.companyname.com`. The sign-in
   bot check only runs on the widget's hostnames (docs/EMAIL.md, section 7); without this, Email me a
   link on their address fails with a bot check error. The free plan allows 10 hostnames per widget,
   and `bergeronmaps.com` and `bergeronmaps.workers.dev` already use two, so ask before the ninth company.
5. The Worker checks the record about once a minute while the Branding page is open, and every
   address still waiting each day, using Google's public DNS (`worker/domains.js`). When it finds the
   record it marks the address live: app links, QR codes and access emails then use it. If their DNS
   hides the record (some providers flatten it) and `https://maps.companyname.com/api/domain-ping`
   already answers, use **Mark live** on All accounts.

Removing an address: clear it on All accounts, delete the custom hostname in Cloudflare, its hostname on
the Turnstile widget and the redirect URL in Supabase. QR signs printed with it stop working, so print new ones first.
