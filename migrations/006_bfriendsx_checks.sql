-- The daily limit on asking who's already here (POST /api/onb). RUN THIS BEFORE the site that needs it goes live:
-- without it the check answers "not switched on yet".
-- What's kept: a code for the wallet, a code for the list that was asked about, and how many numbers were in it.
-- Never the numbers themselves, so this table can't say who anybody knows. The codes are keyed (HMAC) with a secret
-- only the server has, and change every day. A day's rows go when that is two days past and somebody next asks.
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

-- True if this wallet may ask about this list today. The same list again is free. One at a time for each wallet, so
-- asking many times at once can't get past the limit.
create or replace function public.bfriendsx_check(p_who text, p_day date, p_list text, p_n int, p_most int)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('bfriendsx_check ' || p_who, 0));
  delete from public.bfriendsx_checks where day < p_day - 1;
  if exists (select 1 from public.bfriendsx_checks where who = p_who and day = p_day and list = p_list) then return true; end if;
  if p_n + coalesce((select sum(n) from public.bfriendsx_checks where who = p_who and day = p_day), 0) > p_most then return false; end if;
  insert into public.bfriendsx_checks (who, day, list, n) values (p_who, p_day, p_list, p_n);
  return true;
end $$;
revoke all on function public.bfriendsx_check(text, date, text, int, int) from public, anon, authenticated;
grant execute on function public.bfriendsx_check(text, date, text, int, int) to service_role;
commit;
