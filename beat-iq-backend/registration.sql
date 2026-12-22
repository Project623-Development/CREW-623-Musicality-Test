-- Install only in the dedicated Beat IQ+ project.
-- Confirm email must be enabled in Supabase Auth.
begin;

create schema if not exists beat_iq_private;
revoke all on schema beat_iq_private from public, anon, authenticated;

create table public.beat_iq_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.beat_iq_signups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  signed_up_at timestamptz not null
);
create index beat_iq_signups_signed_up_at_idx on public.beat_iq_signups (signed_up_at desc);
alter table public.beat_iq_admins enable row level security;
alter table public.beat_iq_signups enable row level security;
revoke all on public.beat_iq_admins, public.beat_iq_signups from public, anon, authenticated;
grant select on public.beat_iq_admins, public.beat_iq_signups to authenticated;

create policy "Read own Beat IQ administrator membership"
on public.beat_iq_admins for select to authenticated
using (user_id = (select auth.uid()));

create policy "Beat IQ administrators can read confirmed signup records"
on public.beat_iq_signups for select to authenticated
using (exists (
  select 1 from public.beat_iq_admins
  where user_id = (select auth.uid())
));

create function beat_iq_private.record_confirmed_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    insert into public.beat_iq_signups (user_id, email, signed_up_at)
    values (new.id, new.email, new.created_at)
    on conflict (user_id) do update set email = excluded.email;
  end if;
  return new;
end;
$$;
revoke all on function beat_iq_private.record_confirmed_signup() from public, anon, authenticated;
create trigger beat_iq_record_confirmed_signup
after insert or update of email, email_confirmed_at on auth.users
for each row execute function beat_iq_private.record_confirmed_signup();

commit;

-- After the owner confirms their account, grant access using the verified UUID.
-- insert into public.beat_iq_admins (user_id) values ('owner UUID');
