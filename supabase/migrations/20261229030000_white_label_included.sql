-- White-label comes with the product (Kegan, 2026-12-29): every company gets its own branding,
-- with no separate fee. Until now `company_branding.enabled` was the paid add-on switch, off unless
-- an admin turned it on. From here every company has a row, on by default, and new companies get
-- theirs when they are created. Admins can still turn it off on All accounts (for example when a
-- client leaves, MSA 18.5), which keeps what the company set, as before.
--
-- Safe to run more than once.

alter table public.company_branding alter column enabled set default true;

-- Every existing company: on. A company an admin turned off on purpose stays off only if it has
-- no row yet, which can't happen (turning off writes the row), so all of them are turned on here;
-- before today "off" only ever meant "hasn't paid", which no longer applies.
insert into public.company_branding (company_id, enabled)
select c.id, true from public.companies c
on conflict (company_id) do update set enabled = true, updated_at = now();

-- New companies, however they are created (setup_company, the paid-order Worker, restore).
create or replace function public.company_branding_for_new_company()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.company_branding (company_id, enabled) values (new.id, true)
  on conflict (company_id) do nothing;
  return new;
end $$;
revoke all on function public.company_branding_for_new_company() from public, anon, authenticated;

drop trigger if exists company_branding_for_new_company on public.companies;
create trigger company_branding_for_new_company
  after insert on public.companies
  for each row execute function public.company_branding_for_new_company();
