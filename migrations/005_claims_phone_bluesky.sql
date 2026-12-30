-- Phone contacts and Bluesky: allow 'phone' and 'bluesky' as claim networks.
-- The way back is to put the old page back and leave this one in place: it only allows two more words, and nothing sends them then.
-- Both changes are in one step, so the table always has a rule. If the table is busy for 3 seconds this gives up and changes nothing: run it again.
begin;
set local lock_timeout = '3s';
alter table public.bfriendsx_claims drop constraint if exists bfriendsx_claims_network_check, add constraint bfriendsx_claims_network_check
  check (network in ('x','facebook','instagram','linkedin','tiktok','youtube','telegram','link','phone','bluesky'));
commit;
