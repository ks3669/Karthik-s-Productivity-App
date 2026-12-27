-- Disposable local database ONLY. The part of Supabase Realtime that our SQL uses, as its own migrations
-- write it (github.com/supabase/realtime, November 2026): where signals are kept, how the database sends one,
-- and how the server finds out what a person may do on a channel.
create schema realtime;
grant usage on schema realtime to anon,authenticated;
create table realtime.messages(id uuid default gen_random_uuid(),topic text not null,extension text not null,payload jsonb,
 event text,private boolean default false,inserted_at timestamp not null default now(),updated_at timestamp not null default now());
alter table realtime.messages enable row level security;
grant select,insert,update on realtime.messages to anon,authenticated;
create function realtime.topic() returns text language sql stable as $$
 select nullif(current_setting('realtime.topic',true),'') $$;
create function realtime.send(payload jsonb,event text,topic text,private boolean default true) returns void language plpgsql as $$
declare generated_id uuid;
begin
 begin
  generated_id:=gen_random_uuid();
  execute format('set local realtime.topic to %L',topic);
  insert into realtime.messages(id,payload,event,topic,private,extension)
   values(generated_id,jsonb_set(payload,'{id}',to_jsonb(generated_id)),event,topic,private,'broadcast');
 exception when others then raise warning 'WarnSendingBroadcastMessage: %',sqlerrm; end;
end $$;
