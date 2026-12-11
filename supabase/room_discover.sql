-- ==============================================================================
-- YouDO — Discover with room stats, and quiet rooms for the owner
-- ==============================================================================
-- discover_rooms: the open rooms you can ask to join, each with what helps you
-- decide: how many are in it (and their pictures, never names), how many are
-- studying now, when someone last studied there, the average focus a day per
-- member over the last 7 days and each of those days. Full rooms and rooms
-- with no study for 14 days are left out (they come back when someone
-- studies). Only room averages leave the server.
--
-- owner_quiet_rooms / owner_delete_quiet_room: the owner's list of rooms with
-- no study for 30+ days, and deleting one. Its members get a one-time notice
-- in Rooms (my_room_notices / dismiss_room_notice). Logged in the activity log.
--
-- discover_squads (rooms_privacy_and_invites.sql) stays for older apps.
-- Apply after hub_room_focus.sql, hub_focus_status.sql and admin_hub.sql.
-- Rerunnable.
-- ==============================================================================

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.room_closed_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  room_name text not null,
  room_emoji text not null default '',
  quiet_days integer not null default 0,
  closed_at timestamptz not null default now()
);
create index if not exists room_closed_notices_user on public.room_closed_notices (user_id, closed_at desc);
alter table public.room_closed_notices enable row level security;
revoke all on public.room_closed_notices from public, anon, authenticated;

-- When someone in the room last studied: the latest end of a synced session or
-- the latest start/stop of a live one. Null when nobody ever did.
create or replace function private.room_last_active(member_ids uuid[])
returns timestamptz language sql stable security definer set search_path = '' as $function$
  select pg_catalog.max(t) from (
    select pg_catalog.to_timestamp(pg_catalog.max(f.end_ms) / 1000.0) as t
      from public.room_focus_sessions f where f.user_id = any(member_ids)
    union all
    select pg_catalog.max(case when s.state = 'idle' then s.updated_at else pg_catalog.now() end)
      from public.focus_status s where s.user_id = any(member_ids)
  ) x;
$function$;
revoke all on function private.room_last_active(uuid[]) from public, anon, authenticated;

create or replace function public.discover_rooms(board_timezone text)
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare
  me uuid := auth.uid();
  today date;
  result jsonb;
begin
  if me is null then raise exception 'Sign in required' using errcode = '42501'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = board_timezone) then raise exception 'Invalid timezone'; end if;
  today := (pg_catalog.now() at time zone board_timezone)::date;
  with open_rooms as (
    select s.*,
      (select pg_catalog.array_agg(m.user_id order by (m.role = 'admin') desc, m.joined_at)
         from public.squad_members m where m.squad_id = s.id and m.status = 'accepted') as members
    from public.squads s
    where s.privacy in ('anyone_can_join', 'public')
      and s.allow_join_requests = true
      and not exists (select 1 from public.squad_members sm where sm.squad_id = s.id and sm.user_id = me)
  ), facts as (
    select r.*,
      coalesce(pg_catalog.cardinality(r.members), 0) as member_count,
      private.room_last_active(coalesce(r.members, '{}')) as last_active_at
    from open_rooms r
  ), shown as (
    select f.* from facts f
    where f.member_count between 1 and f.member_limit - 1
      and coalesce(f.last_active_at, f.created_at) >= pg_catalog.now() - interval '14 days'
  ), days as (
    select sh.id, d.day_key, coalesce(pg_catalog.sum(fd.focus_ms), 0)::bigint as ms
    from shown sh
    cross join lateral pg_catalog.generate_series(today - 6, today, interval '1 day') g(day)
    cross join lateral (select g.day::date as day_key) d
    left join private.room_focus_days(board_timezone, sh.members) fd on fd.day_key = d.day_key
    group by sh.id, d.day_key
  )
  select coalesce(pg_catalog.jsonb_agg(row order by (row->>'studying')::int desc, row->>'last_active_at' desc nulls last), '[]'::jsonb)
  into result
  from (
    select pg_catalog.jsonb_build_object(
      'id', sh.id, 'name', sh.name, 'description', sh.description, 'privacy', sh.privacy,
      'bar_hours', sh.bar_hours, 'allow_join_requests', sh.allow_join_requests,
      'created_at', sh.created_at,
      'member_count', sh.member_count, 'member_limit', sh.member_limit,
      'faces', (select coalesce(pg_catalog.jsonb_agg(p.avatar_url order by u.ord), '[]'::jsonb)
                  from pg_catalog.unnest(sh.members) with ordinality u(uid, ord)
                  left join public.profiles p on p.id = u.uid),
      'studying', (select pg_catalog.count(*) from public.focus_status fs
                    where fs.user_id = any(sh.members) and fs.state = 'focusing'
                      and fs.started_at > pg_catalog.now() - interval '24 hours'),
      'last_active_at', sh.last_active_at,
      'day_ms', (select pg_catalog.jsonb_agg(pg_catalog.round(dd.ms::numeric / sh.member_count) order by dd.day_key)
                   from days dd where dd.id = sh.id)
    ) as row
    from shown sh
  ) rows;
  return result;
end;
$function$;
revoke execute on function public.discover_rooms(text) from public, anon;
grant execute on function public.discover_rooms(text) to authenticated;

-- The owner's list: rooms where nobody studied for at least `min_days` days.
create or replace function public.owner_quiet_rooms(min_days integer default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
declare result jsonb;
begin
  if not public.is_community_owner() then raise exception 'Owner required' using errcode = '42501'; end if;
  with rooms as (
    select s.id, s.name, s.description, s.created_at, s.privacy, s.allow_join_requests,
      (select pg_catalog.array_agg(m.user_id order by m.joined_at) from public.squad_members m
         where m.squad_id = s.id and m.status = 'accepted') as members
    from public.squads s
  ), facts as (
    select r.*, private.room_last_active(coalesce(r.members, '{}')) as last_active_at
    from rooms r
  )
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', f.id, 'name', f.name, 'description', f.description, 'created_at', f.created_at,
      'last_active_at', f.last_active_at,
      'quiet_days', (pg_catalog.now()::date - coalesce(f.last_active_at, f.created_at)::date),
      'member_count', coalesce(pg_catalog.cardinality(f.members), 0),
      'usernames', (select coalesce(pg_catalog.jsonb_agg(p.username order by u.ord), '[]'::jsonb)
                      from pg_catalog.unnest(f.members) with ordinality u(uid, ord)
                      join public.profiles p on p.id = u.uid),
      'open', f.privacy in ('anyone_can_join', 'public') and f.allow_join_requests
    ) order by coalesce(f.last_active_at, f.created_at)), '[]'::jsonb)
  into result
  from facts f
  where coalesce(f.last_active_at, f.created_at) < pg_catalog.now() - pg_catalog.make_interval(days => greatest(coalesce(min_days, 30), 30));
  return result;
end;
$function$;
revoke execute on function public.owner_quiet_rooms(integer) from public, anon;
grant execute on function public.owner_quiet_rooms(integer) to authenticated;

-- Deletes a room quiet for 30+ days; its members get a notice. Returns how many.
create or replace function public.owner_delete_quiet_room(target_room uuid)
returns integer language plpgsql security definer set search_path = '' as $function$
declare
  room public.squads%rowtype;
  members uuid[];
  last_at timestamptz;
  quiet integer;
begin
  if not public.is_community_owner() then raise exception 'Owner required' using errcode = '42501'; end if;
  select * into room from public.squads where id = target_room for update;
  if not found then raise exception 'That room is already gone.'; end if;
  select pg_catalog.array_agg(m.user_id) into members from public.squad_members m
    where m.squad_id = target_room and m.status = 'accepted';
  last_at := private.room_last_active(coalesce(members, '{}'));
  if coalesce(last_at, room.created_at) >= pg_catalog.now() - interval '30 days' then
    raise exception 'Someone studied there in the last 30 days, so it stays.';
  end if;
  quiet := pg_catalog.now()::date - coalesce(last_at, room.created_at)::date;
  insert into public.room_closed_notices (user_id, room_name, room_emoji, quiet_days)
    select u, room.name, coalesce(room.description, ''), quiet from pg_catalog.unnest(coalesce(members, '{}')) u;
  delete from public.squads where id = target_room;
  insert into public.community_audit_log (admin_id, action, reason)
    values (auth.uid(), 'room.deleted', room.name || ' · ' || coalesce(pg_catalog.cardinality(members), 0) || ' members · quiet ' || quiet || ' days');
  return coalesce(pg_catalog.cardinality(members), 0);
end;
$function$;
revoke execute on function public.owner_delete_quiet_room(uuid) from public, anon;
grant execute on function public.owner_delete_quiet_room(uuid) to authenticated;

create or replace function public.my_room_notices()
returns jsonb language sql stable security definer set search_path = '' as $function$
  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', n.id, 'room_name', n.room_name, 'room_emoji', n.room_emoji, 'quiet_days', n.quiet_days, 'closed_at', n.closed_at
    ) order by n.closed_at desc), '[]'::jsonb)
  from public.room_closed_notices n where n.user_id = auth.uid();
$function$;
revoke execute on function public.my_room_notices() from public, anon;
grant execute on function public.my_room_notices() to authenticated;

create or replace function public.dismiss_room_notice(target_notice uuid)
returns void language sql security definer set search_path = '' as $function$
  delete from public.room_closed_notices where id = target_notice and user_id = auth.uid();
$function$;
revoke execute on function public.dismiss_room_notice(uuid) from public, anon;
grant execute on function public.dismiss_room_notice(uuid) to authenticated;

commit;
