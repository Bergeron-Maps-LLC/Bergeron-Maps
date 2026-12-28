-- Stripe events the Worker has already handled, so a repeated delivery sends no second email.
--
-- Stripe can deliver one event more than once, even after the Worker answered 200 (docs: "Handle
-- duplicate events"). Opening or pausing an account and referral credits are already safe to repeat,
-- but each delivery also emailed the inbox, and an expired Checkout page emailed the buyer a reminder.
-- The Worker asks stripe_event_handled before it acts and calls mark_stripe_event_handled after its
-- emails went out, so a failed attempt is still retried. Only the Worker calls these, with the
-- service role key. Stripe stops retrying after 3 days, so ids older than 30 days are cleared.

create table if not exists public.stripe_events (
  id text primary key check (length(id) between 1 and 255),
  handled_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on public.stripe_events from anon, authenticated;

create or replace function public.stripe_event_handled(p_id text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.stripe_events where id = p_id);
$$;

create or replace function public.mark_stripe_event_handled(p_id text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.stripe_events (id) values (p_id) on conflict (id) do nothing;
  delete from public.stripe_events where handled_at < now() - interval '30 days';
end $$;

revoke execute on function public.stripe_event_handled(text) from public, anon, authenticated;
revoke execute on function public.mark_stripe_event_handled(text) from public, anon, authenticated;
grant execute on function public.stripe_event_handled(text) to service_role;
grant execute on function public.mark_stripe_event_handled(text) to service_role;
