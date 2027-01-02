-- Apply in the Supabase SQL Editor before releasing the look at price pages. Until it has run,
-- every press on "Look for a lower price" ends with "The check did not get through."
-- Needs none of the app's other files. Safe to run again: a number you have changed stays. It adds
-- two small tables and one function, and changes no existing data. The current app ignores all of it.
begin;
create schema if not exists account_private;
revoke all on schema account_private from public,anon,authenticated;

-- One row for the whole app: how many looks everybody together gets in one day.
create table if not exists account_private.price_check_rules(
 only_row boolean primary key default true check(only_row),
 -- Vercel gives 4 hours of processor time in 30 days and pauses the whole app when they run out.
 -- Smart search may use 3.5 of them. That leaves 60 seconds a day for everything else, and a look
 -- that somebody makes as slow as possible costs about one. 0 switches the price check off.
 a_day integer not null default 60 check(a_day between 0 and 600)
);
insert into account_private.price_check_rules default values on conflict do nothing;

-- How many looks there were on each day (UTC). Not who looked, and not for which company.
create table if not exists account_private.price_check_days(
 day date primary key,
 looks integer not null default 0
);

alter table account_private.price_check_rules enable row level security;
alter table account_private.price_check_days enable row level security;
revoke all on account_private.price_check_rules,account_private.price_check_days from public,anon,authenticated;

-- Our server asks this right before a look. 'on' means that there was room today, and the look is
-- counted now. 'resting' means that today is full, and 'closed' that the price check is switched
-- off. It takes nothing, so nothing about the look can get into the database.
create or replace function public.price_check_take()
returns text language plpgsql security definer set search_path='' as $$
declare
 today date := (now() at time zone 'utc')::date;
 allowed integer := (select r.a_day from account_private.price_check_rules r);
begin
 if coalesce(allowed,0)=0 then return 'closed'; end if;
 -- On a full day it only reads, so that many calls do not keep the database busy.
 if (select d.looks>=allowed from account_private.price_check_days d where d.day=today) then return 'resting'; end if;
 -- Requests that arrive together wait for each other at the row of today, and each of them compares
 -- with the newest number. So they cannot pass the limit together.
 insert into account_private.price_check_days as d(day,looks) values(today,1)
   on conflict(day) do update set looks=d.looks+1 where d.looks<allowed;
 if not found then return 'resting'; end if;
 delete from account_private.price_check_days d where d.day<today-60;
 return 'on';
end $$;

-- Only for the key that the app uses without an account. Our server never asks with a person's sign-in.
revoke all on function public.price_check_take() from public,anon,authenticated;
grant execute on function public.price_check_take() to anon;
notify pgrst, 'reload schema';
commit;
