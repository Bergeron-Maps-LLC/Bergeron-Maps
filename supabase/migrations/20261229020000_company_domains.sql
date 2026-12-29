-- White-label map addresses (2026-12-29): a white-label company's maps open on its own address,
-- such as maps.companyname.com, instead of bergeronmaps.com. Our team sets the address up (Kegan,
-- 2026-12-29): an admin types it in All accounts, someone with access to the company's DNS points it
-- at us with one CNAME record, and the Worker checks it until it answers (worker/domains.js). Until
-- then the account lead's Branding page says to check back soon.
--
--   - domain: the address, lower case, one per company and never shared.
--   - domain_live: set by the Worker (service role) once https://<domain> reaches our app.
--   - get_domain_brand: what the sign-in screen on that address shows, for visitors who aren't
--     signed in yet. It answers only for a company with white-label on.

alter table public.company_branding
  add column if not exists domain text unique
    check (domain is null or (domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$' and char_length(domain) <= 253
      and domain !~ '(^|\.)bergeronmaps\.com$')),
  add column if not exists domain_live boolean not null default false,
  add column if not exists domain_checked_at timestamptz;

-- Admins only: set or clear a company's address. A new address starts as not live.
create or replace function public.admin_set_company_domain(p_company uuid, p_domain text)
returns void
language plpgsql security definer set search_path = public as $$
declare v text := nullif(lower(btrim(coalesce(p_domain, ''), ' ./')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'Only Bergeron Maps can set a company''s map address.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.company_branding where company_id = p_company and enabled) then
    raise exception 'Turn white-label on for this company first.' using errcode = '42501';
  end if;
  if v is not null and exists (select 1 from public.company_branding where domain = v and company_id <> p_company) then
    raise exception 'Another company already uses that address.' using errcode = '23505';
  end if;
  update public.company_branding
     set domain = v,
         domain_live = case when domain is not distinct from v then domain_live else false end,
         domain_checked_at = case when domain is not distinct from v then domain_checked_at else null end,
         updated_at = now(),
         updated_by = auth.uid()
   where company_id = p_company;
exception when check_violation then
  raise exception 'That isn''t a web address like maps.companyname.com.' using errcode = '22023';
end $$;
revoke all on function public.admin_set_company_domain(uuid, text) from public, anon;
grant execute on function public.admin_set_company_domain(uuid, text) to authenticated;

-- The brand for the sign-in screen on a company's own address.
create or replace function public.get_domain_brand(p_host text)
returns table (company_name text, display_name text, logo_path text, icon_path text, brand_color text, bar_color text)
language sql stable security definer set search_path = public as $$
  select c.name, b.display_name, b.logo_path, b.icon_path, b.brand_color, b.bar_color
  from public.company_branding b
  join public.companies c on c.id = b.company_id
  where b.enabled and b.domain = lower(trim(p_host))
$$;
revoke all on function public.get_domain_brand(text) from public;
grant execute on function public.get_domain_brand(text) to anon, authenticated;

-- Admins only: mark the address live (or not) by hand, for when the automatic check can't see the
-- record (a company whose own Cloudflare hides the CNAME, for example).
create or replace function public.admin_set_domain_live(p_company uuid, p_live boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only Bergeron Maps can do that.' using errcode = '42501';
  end if;
  update public.company_branding
     set domain_live = p_live and domain is not null, domain_checked_at = now()
   where company_id = p_company;
end $$;
revoke all on function public.admin_set_domain_live(uuid, boolean) from public, anon;
grant execute on function public.admin_set_domain_live(uuid, boolean) to authenticated;
