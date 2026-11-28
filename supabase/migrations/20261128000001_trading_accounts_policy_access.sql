grant usage on schema private to authenticated;
drop policy if exists trading_accounts_owner_access on public.trading_accounts;
create policy trading_accounts_owner_access on public.trading_accounts
for all to authenticated
using (user_id = (select auth.uid()))
with check (user_id = (select auth.uid()));
