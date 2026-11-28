-- Single-owner access boundary and prop-firm account tracking.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.app_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
revoke all on private.app_owner from public, anon, authenticated;

-- If this Supabase project already has an account, preserve the oldest account as owner.
insert into private.app_owner(singleton,user_id)
select true,id from auth.users order by created_at asc limit 1
on conflict (singleton) do nothing;

create or replace function private.is_app_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.app_owner
    where singleton = true and user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_app_owner() from public, anon;
grant execute on function private.is_app_owner() to authenticated;

create or replace function private.enforce_single_app_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare owner_id uuid;
begin
  insert into private.app_owner(singleton,user_id)
  values (true,new.id)
  on conflict (singleton) do nothing;

  select user_id into owner_id from private.app_owner where singleton = true;
  if owner_id is distinct from new.id then
    raise exception 'This is a private single-owner application.';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_single_app_owner() from public, anon, authenticated;
drop trigger if exists enforce_single_app_owner on auth.users;
create trigger enforce_single_app_owner
after insert on auth.users
for each row execute function private.enforce_single_app_owner();

create table if not exists public.trading_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  firm text not null default '',
  account_type text not null default 'Challenge',
  balance numeric(16,2) not null default 0 check (balance >= 0),
  currency text not null default 'USD' check (currency in ('USD','EUR','XAF')),
  phase text not null default 'Phase 1',
  daily_loss_limit numeric(6,3) not null default 5,
  max_loss_limit numeric(6,3) not null default 10,
  profit_target numeric(6,3) not null default 8,
  created_at timestamptz not null default now()
);
alter table public.trades add column if not exists session text;
alter table public.trades add column if not exists account_id uuid references public.trading_accounts(id) on delete set null;
alter table public.trading_accounts enable row level security;

drop policy if exists trading_accounts_owner_select on public.trading_accounts;
create policy trading_accounts_owner_select on public.trading_accounts
as restrictive for select to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()));
drop policy if exists trading_accounts_owner_insert on public.trading_accounts;
create policy trading_accounts_owner_insert on public.trading_accounts
as restrictive for insert to authenticated
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));
drop policy if exists trading_accounts_owner_update on public.trading_accounts;
create policy trading_accounts_owner_update on public.trading_accounts
as restrictive for update to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()))
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));
drop policy if exists trading_accounts_owner_delete on public.trading_accounts;
create policy trading_accounts_owner_delete on public.trading_accounts
as restrictive for delete to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()));

-- Restrictive policies ensure older permissive policies cannot grant access to another account.
drop policy if exists trades_single_owner_guard on public.trades;
create policy trades_single_owner_guard on public.trades
as restrictive for all to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()))
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));

drop policy if exists profiles_single_owner_guard on public.profiles;
create policy profiles_single_owner_guard on public.profiles
as restrictive for all to authenticated
using (id = (select auth.uid()) and (select private.is_app_owner()))
with check (id = (select auth.uid()) and (select private.is_app_owner()));

drop policy if exists income_single_owner_guard on public.income_entries;
create policy income_single_owner_guard on public.income_entries
as restrictive for all to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()))
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));

drop policy if exists expense_single_owner_guard on public.expense_entries;
create policy expense_single_owner_guard on public.expense_entries
as restrictive for all to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()))
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));

drop policy if exists goals_single_owner_guard on public.goals;
create policy goals_single_owner_guard on public.goals
as restrictive for all to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()))
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));

drop policy if exists tasks_single_owner_guard on public.tasks;
create policy tasks_single_owner_guard on public.tasks
as restrictive for all to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()))
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));

drop policy if exists projects_single_owner_guard on public.projects;
create policy projects_single_owner_guard on public.projects
as restrictive for all to authenticated
using (user_id = (select auth.uid()) and (select private.is_app_owner()))
with check (user_id = (select auth.uid()) and (select private.is_app_owner()));

grant select, insert, update, delete on public.trading_accounts to authenticated;

-- Keep the screenshots bucket private and restrict file operations to the owner UID folder.
update storage.buckets set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg','image/png','image/webp']
where id = 'trade-journal';

drop policy if exists trade_journal_read_own on storage.objects;
create policy trade_journal_read_own on storage.objects for select to authenticated
using (bucket_id = 'trade-journal'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and (select private.is_app_owner()));
drop policy if exists trade_journal_upload_own on storage.objects;
create policy trade_journal_upload_own on storage.objects for insert to authenticated
with check (bucket_id = 'trade-journal'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and (select private.is_app_owner()));
drop policy if exists trade_journal_delete_own on storage.objects;
create policy trade_journal_delete_own on storage.objects for delete to authenticated
using (bucket_id = 'trade-journal'
  and (storage.foldername(name))[1] = (select auth.uid()::text)
  and (select private.is_app_owner()));
