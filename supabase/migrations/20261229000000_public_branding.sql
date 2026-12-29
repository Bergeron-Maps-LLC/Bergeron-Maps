-- White-label branding, step 2 (2026-12-29): visitors on a public map link see the company's own
-- name, logo and colors in place of Bergeron Maps. company_branding has no access for visitors who
-- aren't signed in, so they read it only through this function, and only for the same maps
-- get_public_site opens: a public, published map of a company that isn't paused, reached with
-- both the site link and the map id (the pen test of 2026-12-17 shut lookups by site link alone).
-- It answers nothing when the company has no white-label or it was turned off.
create function public.get_public_branding(p_slug text, p_map uuid)
returns table (
  company_name text,
  display_name text,
  logo_path text,
  icon_path text,
  brand_color text,
  bar_color text
)
language sql stable security definer set search_path = public as $$
  select c.name, b.display_name, b.logo_path, b.icon_path, b.brand_color, b.bar_color
  from public.facilities f
  join public.companies c on c.id = f.company_id
  join public.company_branding b on b.company_id = c.id and b.enabled
  join public.published_maps p on p.facility_id = f.id
  join public.maps m on m.id = p.map_id
  where f.slug = lower(trim(p_slug)) and p.map_id = p_map
    and m.is_public and m.deleted_at is null and c.paused_at is null
$$;
revoke all on function public.get_public_branding(text, uuid) from public;
grant execute on function public.get_public_branding(text, uuid) to anon, authenticated;
