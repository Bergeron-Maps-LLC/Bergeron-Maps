-- White-label emails (2026-12-29): the sign-in emails (sent by the Worker through Supabase's Send
-- Email hook, worker/authEmail.js) and the maintenance notices show a white-label company's name,
-- logo and colors to its people instead of Bergeron Maps. The Worker asks with the service role.
--
-- A person gets a company's brand only when that one company is everything they belong to: someone
-- in two companies, or in a company without white-label, or a Bergeron Maps admin, gets ours, so an
-- email never shows one client's brand to another's people.
create function public.email_brands(p_users uuid[])
returns table (
  user_id uuid,
  company_name text,
  display_name text,
  logo_path text,
  brand_color text,
  bar_color text
)
language sql stable security definer set search_path = public as $$
  select m.user_id, c.name, b.display_name, b.logo_path, b.brand_color, b.bar_color
  from memberships m
  join auth.users u on u.id = m.user_id
  join companies c on c.id = m.company_id
  join company_branding b on b.company_id = c.id and b.enabled
  where m.user_id = any (p_users)
    and not exists (select 1 from memberships o where o.user_id = m.user_id and o.company_id <> m.company_id)
    and not exists (select 1 from platform_admins pa where pa.email = lower(u.email))
$$;
revoke execute on function public.email_brands(uuid[]) from public, anon, authenticated;
grant execute on function public.email_brands(uuid[]) to service_role;
