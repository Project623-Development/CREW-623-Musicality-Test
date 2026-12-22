create table public.beat_iq_sandbox_subscriptions (
  stripe_subscription_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null check (plan in ('individual', 'family', 'studio')),
  status text not null,
  access_until timestamptz not null,
  checked_at timestamptz not null
);
create index on public.beat_iq_sandbox_subscriptions (user_id);
alter table public.beat_iq_sandbox_subscriptions enable row level security;
revoke all on public.beat_iq_sandbox_subscriptions from public, anon, authenticated;
grant select (user_id, plan, status, access_until) on public.beat_iq_sandbox_subscriptions to authenticated;
grant select, insert, update on public.beat_iq_sandbox_subscriptions to service_role;
create policy "Read own Beat IQ sandbox subscriptions"
on public.beat_iq_sandbox_subscriptions for select to authenticated
using (user_id = (select auth.uid()));

create function public.beat_iq_sync_sandbox_subscription(
  subscription_id text, member_id uuid, member_plan text, subscription_status text,
  period_end timestamptz, snapshot_started timestamptz
) returns void language sql security definer set search_path = '' as $$
  insert into public.beat_iq_sandbox_subscriptions as subscriptions
    (stripe_subscription_id, user_id, plan, status, access_until, checked_at)
  select subscription_id, member_id, member_plan, subscription_status, period_end, snapshot_started
  where exists (select 1 from auth.users where id = member_id)
  on conflict (stripe_subscription_id) do update set
    plan = excluded.plan, status = excluded.status,
    access_until = excluded.access_until, checked_at = excluded.checked_at
  where subscriptions.user_id = excluded.user_id
    and subscriptions.checked_at <= excluded.checked_at;
$$;
revoke all on function public.beat_iq_sync_sandbox_subscription(text, uuid, text, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.beat_iq_sync_sandbox_subscription(text, uuid, text, text, timestamptz, timestamptz) to service_role;
