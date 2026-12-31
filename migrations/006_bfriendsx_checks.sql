-- Asking who's already here (POST /api/onb): the daily limits, and the asking itself. RUN THIS BEFORE the site that
-- needs it goes live: without it the check answers "not switched on yet". It can be run twice.
-- What's kept: a code for the wallet or the internet address, a code for the list that was asked about, and how many
-- numbers were in it. Never a number or an address, so this table can't say who anybody knows. The codes are keyed
-- (HMAC) with a secret only the server has, and change every day. Rows two days old go as others ask.
begin;
set local lock_timeout = '5s';
create table if not exists public.bfriendsx_checks (
  who   text not null check (who ~ '^[0-9a-f]{64}$'),
  day   date not null,
  list  text not null check (list ~ '^[0-9a-f]{64}$'),
  n     int  not null check (n between 1 and 5000),
  primary key (who, day, list)
);
create index if not exists bfriendsx_checks_day on public.bfriendsx_checks (day);
alter table public.bfriendsx_checks enable row level security;
revoke all on public.bfriendsx_checks from public, anon, authenticated;

-- 'ok' if this wallet, from this address, may ask about this list today; else whose limit is used up: 'wallet' or 'network'.
-- The same list again is free. Calls for one wallet or one address take turns, always wallet first, so asking many times
-- at once can't get past a limit and two calls can't wait on each other for ever. Clearing out never waits.
create or replace function public.bfriendsx_check(p_who text, p_net text, p_day date, p_list text, p_n int, p_most int, p_net_most int)
returns text language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
begin
  with old as materialized (
    select o.who, o.day, o.list from public.bfriendsx_checks o where o.day < p_day - 1 limit 500 for update skip locked
  ) delete from public.bfriendsx_checks c using old where c.who = old.who and c.day = old.day and c.list = old.list;
  perform pg_advisory_xact_lock(hashtextextended('bfriendsx_check wallet ' || p_who, 0));
  if exists (select 1 from public.bfriendsx_checks where who = p_who and day = p_day and list = p_list) then return 'ok'; end if;
  if p_n + coalesce((select sum(n) from public.bfriendsx_checks where who = p_who and day = p_day), 0) > p_most then return 'wallet'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bfriendsx_check network ' || p_net, 0));
  if p_n + coalesce((select sum(n) from public.bfriendsx_checks where who = p_net and day = p_day), 0) > p_net_most then return 'network'; end if;
  insert into public.bfriendsx_checks (who, day, list, n) values (p_who, p_day, p_list, p_n), (p_net, p_day, p_list, p_n);
  return 'ok';
end $$;
revoke all on function public.bfriendsx_check(text, text, date, text, int, int, int) from public, anon, authenticated;
grant execute on function public.bfriendsx_check(text, text, date, text, int, int, int) to service_role;

-- Which of these X accounts are linked: the number and the handle, nothing else. It's a function so that the numbers go
-- in the body of the request and not in its address, which servers on the way may write down.
create or replace function public.bfriendsx_here(p_ids text[])
returns table (account_id text, handle text) language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select h.account_id, h.handle from public.bx_handles h
  where h.network = 'x' and h.account_id = any (p_ids) and cardinality(p_ids) <= 1000
$$;
revoke all on function public.bfriendsx_here(text[]) from public, anon, authenticated;
grant execute on function public.bfriendsx_here(text[]) to service_role;
commit;
