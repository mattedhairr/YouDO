-- Supabase Snippet Name: YouDO — Success Stories
-- Someone who made it shares their story with YouDO from a finished exam goal;
-- the team (owner and admins) checks it in the Admin Hub, and approved stories
-- show on the Hub's Success stories page. Apply after admin_hub.sql,
-- push_dispatch.sql, hub_push.sql and community_push.sql. Safe to re-run. Run
-- the whole query in the SQL Editor (do not save it).
--
-- A story: first name, exam, hours, days, best streak, a line, and optionally
-- the goal's outline as a plan others can copy (titles only: no dates, hours
-- or progress). A rank ("AIR 318") needs 1 or 2 result screenshots, kept in the
-- private story-proofs bucket (story-proofs/<user id>/<file>) that only the
-- person and the team can open. The screenshots are never shown in a story and
-- are deleted once it is approved or declined: the functions return their
-- paths and the app removes the files through Storage (Supabase doesn't allow
-- deleting storage rows from SQL).
--
-- Status: waiting (for the team) -> asked (the team asked for a change; the
-- person replies or edits, and it is waiting again; after 14 days without a
-- reply it expires) -> published (hidden_at hides it) or declined (final).

begin;

create table if not exists public.success_stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  goal_key text not null,
  first_name text not null,
  exam text not null,
  focus_minutes integer not null default 0,
  days integer not null default 0,
  best_streak integer not null default 0,
  -- The daily bar (hours) during the best streak: lowest and highest; null = any focus counted.
  streak_min_bar numeric,
  streak_max_bar numeric,
  line text not null default '',
  plan jsonb,
  rank integer,
  rank_checked boolean not null default false,
  result_name text,
  proofs text[] not null default '{}',
  status text not null default 'waiting',
  hidden_at timestamptz,
  asked_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references auth.users (id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint success_stories_status check (status in ('waiting', 'asked', 'published', 'declined', 'expired')),
  constraint success_stories_one_per_goal unique (user_id, goal_key)
);
-- Added after the first version of this file.
alter table public.success_stories add column if not exists streak_min_bar numeric;
alter table public.success_stories add column if not exists streak_max_bar numeric;
create index if not exists success_stories_status_idx on public.success_stories (status, updated_at desc);

create table if not exists public.success_story_messages (
  id bigint generated always as identity primary key,
  story_id uuid not null references public.success_stories (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  from_staff boolean not null,
  kind text not null default 'note',
  body text not null default '',
  reasons text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint success_story_messages_kind check (kind in ('ask', 'reply', 'decline', 'note'))
);
create index if not exists success_story_messages_story_idx on public.success_story_messages (story_id, id);

create table if not exists public.success_story_tags (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  on_top boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists success_story_tags_label_idx on public.success_story_tags (lower(label));

create table if not exists public.success_story_tag_links (
  story_id uuid not null references public.success_stories (id) on delete cascade,
  tag_id uuid not null references public.success_story_tags (id) on delete cascade,
  primary key (story_id, tag_id)
);
create index if not exists success_story_tag_links_tag_idx on public.success_story_tag_links (tag_id);

create table if not exists public.success_story_plan_uses (
  story_id uuid not null references public.success_stories (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  used_at timestamptz not null default now(),
  primary key (story_id, user_id)
);

-- Everything goes through the functions below.
alter table public.success_stories enable row level security;
alter table public.success_story_messages enable row level security;
alter table public.success_story_tags enable row level security;
alter table public.success_story_tag_links enable row level security;
alter table public.success_story_plan_uses enable row level security;
revoke all on public.success_stories, public.success_story_messages, public.success_story_tags,
  public.success_story_tag_links, public.success_story_plan_uses from public, anon, authenticated;

-- The screenshots: private, small, pictures only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('story-proofs', 'story-proofs', false, 524288, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists story_proofs_read on storage.objects;
create policy story_proofs_read on storage.objects for select to authenticated
  using (bucket_id = 'story-proofs' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_community_admin())));
drop policy if exists story_proofs_insert_own on storage.objects;
create policy story_proofs_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'story-proofs' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists story_proofs_delete on storage.objects;
create policy story_proofs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'story-proofs' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_community_admin())));

-- Asked requests with no answer for 14 days expire; their screenshots' paths
-- come back so the caller can delete the files. Only one person's, or all.
create or replace function private.expire_success_stories(only_user uuid default null)
returns text[] language plpgsql security definer set search_path = '' as $$
declare paths text[];
begin
  select coalesce(array_agg(p), '{}') into paths
  from public.success_stories s, unnest(s.proofs) p
  where s.status = 'asked' and s.asked_at < now() - interval '14 days'
    and (only_user is null or s.user_id = only_user);
  update public.success_stories s set status = 'expired', proofs = '{}', result_name = null, updated_at = now()
  where s.status = 'asked' and s.asked_at < now() - interval '14 days'
    and (only_user is null or s.user_id = only_user);
  return paths;
end; $$;
revoke all on function private.expire_success_stories(uuid) from public, anon, authenticated;

-- A plan's size: top-level parts, the items under them, and its shape (the
-- items under each of the first 6 parts, for the small bars on a plan card).
create or replace function private.story_plan_counts(plan jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when plan is null or jsonb_typeof(plan) <> 'array' then null else jsonb_build_object(
    'parts', jsonb_array_length(plan),
    'items', coalesce((select sum(case when jsonb_typeof(n -> 'c') = 'array' then jsonb_array_length(n -> 'c') else 0 end)
      from jsonb_array_elements(plan) n), 0),
    'shape', coalesce((select jsonb_agg(case when jsonb_typeof(n -> 'c') = 'array' then jsonb_array_length(n -> 'c') else 0 end order by i)
      from jsonb_array_elements(plan) with ordinality e(n, i) where i <= 6), '[]'::jsonb)
  ) end;
$$;
revoke all on function private.story_plan_counts(jsonb) from public, anon, authenticated;

-- The conversation on a story. Staff names are shown only to staff.
create or replace function private.story_messages(story uuid, for_staff boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'from_staff', m.from_staff, 'kind', m.kind, 'body', m.body, 'reasons', to_jsonb(m.reasons),
    'at', m.created_at,
    'author', case when for_staff then private.push_handle(m.author_id) else null end
  ) order by m.id), '[]'::jsonb)
  from public.success_story_messages m where m.story_id = story;
$$;
revoke all on function private.story_messages(uuid, boolean) from public, anon, authenticated;

-- The person's own view of a story.
create or replace function private.my_story_json(s public.success_stories)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'goal_key', s.goal_key, 'first_name', s.first_name, 'exam', s.exam,
    'focus_minutes', s.focus_minutes, 'days', s.days, 'best_streak', s.best_streak, 'streak_min_bar', s.streak_min_bar, 'streak_max_bar', s.streak_max_bar, 'line', s.line,
    'has_plan', s.plan is not null, 'rank', s.rank, 'rank_checked', s.rank_checked, 'result_name', s.result_name,
    'proofs', to_jsonb(s.proofs), 'status', s.status, 'hidden', s.hidden_at is not null,
    'asked_at', s.asked_at, 'published_at', s.published_at, 'created_at', s.created_at, 'updated_at', s.updated_at,
    'plan_uses', (select count(*) from public.success_story_plan_uses u where u.story_id = s.id),
    'messages', private.story_messages(s.id, false)
  );
$$;
revoke all on function private.my_story_json(public.success_stories) from public, anon, authenticated;

-- Send a story, or send it again after a change was asked (or after it
-- expired). payload: goal_key, first_name, exam, focus_minutes, days,
-- best_streak, streak_min_bar, streak_max_bar (hours or null), line, plan (array of {t, c} or null), rank (or null), proofs
-- (1-2 paths in your own folder, only with a rank), result_name, reply.
-- Returns the story and the paths of screenshots no longer used.
create or replace function public.submit_success_story(payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
declare old public.success_stories;
declare saved public.success_stories;
declare k text := btrim(coalesce(payload ->> 'goal_key', ''));
declare fname text := btrim(coalesce(payload ->> 'first_name', ''));
declare ex text := btrim(coalesce(payload ->> 'exam', ''));
declare ln text := btrim(coalesce(payload ->> 'line', ''));
declare rn text := nullif(btrim(coalesce(payload ->> 'result_name', '')), '');
declare reply text := btrim(coalesce(payload ->> 'reply', ''));
declare pl jsonb := case when jsonb_typeof(payload -> 'plan') = 'array' then payload -> 'plan' else null end;
declare rk integer := (nullif(payload ->> 'rank', ''))::integer;
declare mins integer := coalesce((payload ->> 'focus_minutes')::integer, 0);
declare ds integer := coalesce((payload ->> 'days')::integer, 0);
declare streak integer := coalesce((payload ->> 'best_streak')::integer, 0);
declare bar_lo numeric := (nullif(payload ->> 'streak_min_bar', ''))::numeric;
declare bar_hi numeric := (nullif(payload ->> 'streak_max_bar', ''))::numeric;
declare pr text[];
declare p text;
declare removed text[] := '{}';
declare open_count integer;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if public.is_community_banned(me) then raise exception 'Your account can''t share stories' using errcode = '42501'; end if;
  if jsonb_typeof(payload -> 'proofs') = 'array' then
    select coalesce(array_agg(x), '{}') into pr from jsonb_array_elements_text(payload -> 'proofs') x;
  else
    pr := '{}';
  end if;
  if char_length(k) not between 1 and 80 then raise exception 'Missing goal'; end if;
  if char_length(fname) not between 1 and 40 then raise exception 'Type a first name (up to 40 letters)'; end if;
  if char_length(ex) not between 1 and 60 then raise exception 'Type the exam (up to 60 letters)'; end if;
  if char_length(ln) > 120 then raise exception 'The line is too long (up to 120 letters)'; end if;
  if char_length(reply) > 300 then raise exception 'The reply is too long (up to 300 letters)'; end if;
  if rn is not null and char_length(rn) > 80 then raise exception 'The name on the result is too long'; end if;
  if mins not between 0 and 1000000 or ds not between 0 and 10000 or streak not between 0 and 10000 then raise exception 'Numbers out of range'; end if;
  if (bar_lo is not null and bar_lo not between 0 and 24) or (bar_hi is not null and bar_hi not between 0 and 24) then raise exception 'The daily bar is out of range'; end if;
  if pl is not null and (jsonb_array_length(pl) = 0 or char_length(pl::text) > 40000) then raise exception 'The plan is empty or too big'; end if;
  if rk is not null and rk not between 1 and 9999999 then raise exception 'Type a rank from 1'; end if;
  if rk is null and cardinality(pr) > 0 then raise exception 'Screenshots go with a rank'; end if;
  if rk is not null and cardinality(pr) not between 1 and 2 then raise exception 'Add 1 or 2 result screenshots'; end if;
  foreach p in array pr loop
    if p not like me::text || '/%' or p like '%..%' or char_length(p) > 200 then raise exception 'Screenshot not in your folder'; end if;
  end loop;

  select * into old from public.success_stories where user_id = me and goal_key = k for update;
  if found then
    if old.status = 'declined' then raise exception 'This story was declined' using errcode = '42501'; end if;
    if old.status = 'published' then raise exception 'This story is already published' using errcode = '42501'; end if;
    select coalesce(array_agg(x), '{}') into removed from unnest(old.proofs) x where not (x = any (pr));
    update public.success_stories set first_name = fname, exam = ex, focus_minutes = mins, days = ds, best_streak = streak, streak_min_bar = bar_lo, streak_max_bar = bar_hi,
      line = ln, plan = pl, rank = rk, result_name = case when rk is null then null else rn end, proofs = pr,
      status = 'waiting', updated_at = now()
    where id = old.id returning * into saved;
    if reply <> '' or old.status = 'asked' then
      insert into public.success_story_messages (story_id, author_id, from_staff, kind, body)
      values (saved.id, me, false, 'reply', case when reply <> '' then reply else 'Sent again with changes.' end);
    end if;
  else
    select count(*) into open_count from public.success_stories where user_id = me and status in ('waiting', 'asked');
    if open_count >= 3 then raise exception 'Wait for your other stories to be checked' using errcode = '42501'; end if;
    insert into public.success_stories (user_id, goal_key, first_name, exam, focus_minutes, days, best_streak, streak_min_bar, streak_max_bar, line, plan, rank, result_name, proofs)
    values (me, k, fname, ex, mins, ds, streak, bar_lo, bar_hi, ln, pl, rk, case when rk is null then null else rn end, pr)
    returning * into saved;
  end if;
  return jsonb_build_object('story', private.my_story_json(saved), 'removed', to_jsonb(removed));
end; $$;
revoke execute on function public.submit_success_story(jsonb) from public, anon;
grant execute on function public.submit_success_story(jsonb) to authenticated;

-- Answer the team without changing anything; the story waits for them again.
create or replace function public.reply_success_story(story uuid, body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
declare s public.success_stories;
declare txt text := btrim(coalesce(body, ''));
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if char_length(txt) not between 1 and 300 then raise exception 'Write a reply (up to 300 letters)'; end if;
  select * into s from public.success_stories where id = story and user_id = me for update;
  if not found then raise exception 'Story not found'; end if;
  if s.status not in ('asked', 'waiting') then raise exception 'This story can''t get replies now' using errcode = '42501'; end if;
  insert into public.success_story_messages (story_id, author_id, from_staff, kind, body) values (s.id, me, false, 'reply', txt);
  update public.success_stories set status = 'waiting', updated_at = now() where id = s.id returning * into s;
  return private.my_story_json(s);
end; $$;
revoke execute on function public.reply_success_story(uuid, text) from public, anon;
grant execute on function public.reply_success_story(uuid, text) to authenticated;

-- Your stories, with the team's messages; expired screenshots to delete.
create or replace function public.my_success_stories()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
declare gone text[];
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  gone := private.expire_success_stories(me);
  return jsonb_build_object(
    'stories', coalesce((select jsonb_agg(private.my_story_json(s) order by s.created_at desc) from public.success_stories s where s.user_id = me), '[]'::jsonb),
    'removed', to_jsonb(gone)
  );
end; $$;
revoke execute on function public.my_success_stories() from public, anon;
grant execute on function public.my_success_stories() to authenticated;

-- Take a story back (a request or a published story). Returns the
-- screenshots' paths to delete.
create or replace function public.withdraw_success_story(story uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
declare paths text[];
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  delete from public.success_stories where id = story and user_id = me returning proofs into paths;
  if not found then raise exception 'Story not found'; end if;
  return jsonb_build_object('removed', to_jsonb(coalesce(paths, '{}')));
end; $$;
revoke execute on function public.withdraw_success_story(uuid) from public, anon;
grant execute on function public.withdraw_success_story(uuid) to authenticated;

-- What a reader sees of a published story.
create or replace function private.public_story_json(s public.success_stories)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id, 'first_name', s.first_name, 'exam', s.exam,
    'avatar_url', (select pr.avatar_url from public.profiles pr where pr.id = s.user_id),
    'is_backer', coalesce((select pr.is_backer from public.profiles pr where pr.id = s.user_id), false),
    'focus_minutes', s.focus_minutes, 'days', s.days, 'best_streak', s.best_streak, 'streak_min_bar', s.streak_min_bar, 'streak_max_bar', s.streak_max_bar, 'line', s.line,
    'rank', case when s.rank_checked then s.rank else null end, 'rank_checked', s.rank_checked,
    'plan', private.story_plan_counts(s.plan),
    'plan_uses', (select count(*) from public.success_story_plan_uses u where u.story_id = s.id),
    'tags', coalesce((select jsonb_agg(l.tag_id) from public.success_story_tag_links l where l.story_id = s.id), '[]'::jsonb),
    'published_at', s.published_at, 'mine', s.user_id = auth.uid()
  );
$$;
revoke all on function private.public_story_json(public.success_stories) from public, anon, authenticated;

-- The Success stories page (signed in): the tags (those on top first, in
-- their order) and every published story, newest first.
create or replace function public.success_stories_page()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return jsonb_build_object(
    'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'on_top', t.on_top) order by t.on_top desc, t.position, lower(t.label))
      from public.success_story_tags t
      where exists (select 1 from public.success_story_tag_links l join public.success_stories s on s.id = l.story_id
        where l.tag_id = t.id and s.status = 'published' and s.hidden_at is null)), '[]'::jsonb),
    'stories', coalesce((select jsonb_agg(private.public_story_json(s) order by s.published_at desc)
      from (select * from public.success_stories where status = 'published' and hidden_at is null order by published_at desc limit 500) s), '[]'::jsonb)
  );
end; $$;
revoke execute on function public.success_stories_page() from public, anon;
grant execute on function public.success_stories_page() to authenticated;

-- Signed out: how many there are and a glimpse of three (no plans).
create or replace function public.success_stories_preview()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'total', (select count(*) from public.success_stories where status = 'published' and hidden_at is null),
    'stories', coalesce((select jsonb_agg(jsonb_build_object(
        'first_name', s.first_name, 'exam', s.exam, 'focus_minutes', s.focus_minutes, 'days', s.days,
        'best_streak', s.best_streak, 'streak_min_bar', s.streak_min_bar, 'streak_max_bar', s.streak_max_bar, 'rank', case when s.rank_checked then s.rank else null end, 'rank_checked', s.rank_checked
      ) order by s.published_at desc)
      from (select * from public.success_stories where status = 'published' and hidden_at is null order by published_at desc limit 3) s), '[]'::jsonb)
  );
$$;
revoke execute on function public.success_stories_preview() from public;
grant execute on function public.success_stories_preview() to anon, authenticated;

-- A story's plan: for readers once published, for its author, and for the team.
create or replace function public.success_story_plan(story uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.success_stories;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select * into s from public.success_stories where id = story;
  if not found or not (
    (s.status = 'published' and s.hidden_at is null) or s.user_id = auth.uid() or public.is_community_admin()
  ) then raise exception 'Story not found'; end if;
  return s.plan;
end; $$;
revoke execute on function public.success_story_plan(uuid) from public, anon;
grant execute on function public.success_story_plan(uuid) to authenticated;

-- Someone copied the plan into their goals (each person counts once; never
-- the author).
create or replace function public.count_success_story_use(story uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  insert into public.success_story_plan_uses (story_id, user_id)
  select s.id, auth.uid() from public.success_stories s
  where s.id = story and s.status = 'published' and s.hidden_at is null and s.plan is not null and s.user_id <> auth.uid()
  on conflict do nothing;
end; $$;
revoke execute on function public.count_success_story_use(uuid) from public, anon;
grant execute on function public.count_success_story_use(uuid) to authenticated;

-- The team's view: requests (waiting and asked), published stories (hidden
-- too) and the tags. Expires old asked requests first and returns their
-- screenshots' paths to delete.
create or replace function public.admin_success_stories()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare gone text[];
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  gone := private.expire_success_stories(null);
  return jsonb_build_object(
    'stories', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'user_id', s.user_id,
        'username', (select pr.username from public.profiles pr where pr.id = s.user_id),
        'display_name', (select pr.display_name from public.profiles pr where pr.id = s.user_id),
        'avatar_url', (select pr.avatar_url from public.profiles pr where pr.id = s.user_id),
        'is_backer', coalesce((select pr.is_backer from public.profiles pr where pr.id = s.user_id), false),
        'first_name', s.first_name, 'exam', s.exam, 'focus_minutes', s.focus_minutes, 'days', s.days,
        'best_streak', s.best_streak, 'streak_min_bar', s.streak_min_bar, 'streak_max_bar', s.streak_max_bar, 'line', s.line, 'rank', s.rank, 'rank_checked', s.rank_checked,
        'result_name', s.result_name, 'proofs', to_jsonb(s.proofs), 'status', s.status,
        'hidden', s.hidden_at is not null, 'plan', case when s.status in ('waiting', 'asked') then s.plan else null end,
        'plan_counts', private.story_plan_counts(s.plan),
        'plan_uses', (select count(*) from public.success_story_plan_uses u where u.story_id = s.id),
        'tags', coalesce((select jsonb_agg(l.tag_id) from public.success_story_tag_links l where l.story_id = s.id), '[]'::jsonb),
        'asked_at', s.asked_at, 'published_at', s.published_at, 'created_at', s.created_at, 'updated_at', s.updated_at,
        'messages', private.story_messages(s.id, true)
      ) order by s.updated_at desc)
      from (select * from public.success_stories where status in ('waiting', 'asked', 'published') order by updated_at desc limit 500) s), '[]'::jsonb),
    'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'label', t.label, 'on_top', t.on_top, 'position', t.position,
        'stories', (select count(*) from public.success_story_tag_links l where l.tag_id = t.id)) order by t.on_top desc, t.position, lower(t.label))
      from public.success_story_tags t), '[]'::jsonb),
    'removed', to_jsonb(gone)
  );
end; $$;
revoke execute on function public.admin_success_stories() from public, anon;
grant execute on function public.admin_success_stories() to authenticated;

-- Approve, ask for a change, or decline. Approving or declining returns the
-- screenshots' paths to delete. exam_name corrects the exam; keep_rank false
-- publishes without the rank (when the screenshots don't show it).
create or replace function public.admin_review_success_story(story uuid, decision text, note text default '',
  reasons text[] default '{}', exam_name text default null, keep_rank boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
declare s public.success_stories;
declare txt text := btrim(coalesce(note, ''));
declare ex text := nullif(btrim(coalesce(exam_name, '')), '');
declare paths text[] := '{}';
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  if decision not in ('approve', 'ask', 'decline') then raise exception 'Unknown decision'; end if;
  if char_length(txt) > 300 then raise exception 'The note is too long (up to 300 letters)'; end if;
  if ex is not null and char_length(ex) > 60 then raise exception 'The exam is too long'; end if;
  if cardinality(coalesce(reasons, '{}')) > 6 then raise exception 'Too many reasons'; end if;
  select * into s from public.success_stories where id = story for update;
  if not found then raise exception 'Story not found'; end if;
  if s.status not in ('waiting', 'asked') then raise exception 'This story was already decided' using errcode = '42501'; end if;
  if decision = 'ask' and txt = '' and cardinality(coalesce(reasons, '{}')) = 0 then raise exception 'Say what to change'; end if;
  if decision = 'decline' and txt = '' and cardinality(coalesce(reasons, '{}')) = 0 then raise exception 'Say why, so they know'; end if;

  if decision = 'approve' then
    paths := s.proofs;
    update public.success_stories set status = 'published', published_at = now(), decided_at = now(), decided_by = me,
      exam = coalesce(ex, exam),
      rank = case when keep_rank then rank else null end,
      rank_checked = keep_rank and rank is not null,
      proofs = '{}', result_name = null, updated_at = now()
    where id = s.id;
    if txt <> '' then
      insert into public.success_story_messages (story_id, author_id, from_staff, kind, body) values (s.id, me, true, 'note', txt);
    end if;
  elsif decision = 'ask' then
    -- The message first: the push reads it.
    insert into public.success_story_messages (story_id, author_id, from_staff, kind, body, reasons)
    values (s.id, me, true, 'ask', txt, coalesce(reasons, '{}'));
    update public.success_stories set status = 'asked', asked_at = now(), exam = coalesce(ex, exam), updated_at = now() where id = s.id;
  else
    paths := s.proofs;
    update public.success_stories set status = 'declined', decided_at = now(), decided_by = me,
      proofs = '{}', result_name = null, updated_at = now()
    where id = s.id;
    insert into public.success_story_messages (story_id, author_id, from_staff, kind, body, reasons)
    values (s.id, me, true, 'decline', txt, coalesce(reasons, '{}'));
  end if;
  insert into public.community_audit_log (admin_id, action, target_user_id, reason)
  values (me, 'story.' || case decision when 'approve' then 'approved' when 'ask' then 'asked' else 'declined' end, s.user_id, left(txt, 200));
  return jsonb_build_object('removed', to_jsonb(paths));
end; $$;
revoke execute on function public.admin_review_success_story(uuid, text, text, text[], text, boolean) from public, anon;
grant execute on function public.admin_review_success_story(uuid, text, text, text[], text, boolean) to authenticated;

-- Hide a published story from the page, or show it again.
create or replace function public.admin_hide_success_story(story uuid, hide boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  update public.success_stories set hidden_at = case when hide then coalesce(hidden_at, now()) else null end, updated_at = now()
  where id = story and status = 'published' returning user_id into who;
  if not found then raise exception 'Story not found'; end if;
  insert into public.community_audit_log (admin_id, action, target_user_id) values (auth.uid(), case when hide then 'story.hidden' else 'story.shown' end, who);
end; $$;
revoke execute on function public.admin_hide_success_story(uuid, boolean) from public, anon;
grant execute on function public.admin_hide_success_story(uuid, boolean) to authenticated;

-- Tags: make one or rename it (and whether it shows on top).
create or replace function public.admin_save_success_story_tag(tag uuid, tag_label text, show_on_top boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare txt text := btrim(coalesce(tag_label, ''));
declare saved uuid;
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  if char_length(txt) not between 1 and 30 then raise exception 'Type a tag (up to 30 letters)'; end if;
  if exists (select 1 from public.success_story_tags where lower(label) = lower(txt) and id is distinct from tag) then
    raise exception 'That tag already exists';
  end if;
  if tag is null then
    if (select count(*) from public.success_story_tags) >= 60 then raise exception 'Too many tags'; end if;
    insert into public.success_story_tags (label, on_top, position)
    values (txt, coalesce(show_on_top, false), coalesce((select max(position) + 1 from public.success_story_tags), 0))
    returning id into saved;
  else
    update public.success_story_tags set label = txt, on_top = coalesce(show_on_top, on_top) where id = tag returning id into saved;
    if saved is null then raise exception 'Tag not found'; end if;
  end if;
  return saved;
end; $$;
revoke execute on function public.admin_save_success_story_tag(uuid, text, boolean) from public, anon;
grant execute on function public.admin_save_success_story_tag(uuid, text, boolean) to authenticated;

create or replace function public.admin_delete_success_story_tag(tag uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  delete from public.success_story_tags where id = tag;
end; $$;
revoke execute on function public.admin_delete_success_story_tag(uuid) from public, anon;
grant execute on function public.admin_delete_success_story_tag(uuid) to authenticated;

-- The order of the tags (ids in order; others keep theirs after them).
create or replace function public.admin_order_success_story_tags(tags uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  update public.success_story_tags t set position = o.n - 1
  from unnest(tags) with ordinality o(id, n) where t.id = o.id;
  update public.success_story_tags t set position = cardinality(tags) + t.position
  where not (t.id = any (tags));
end; $$;
revoke execute on function public.admin_order_success_story_tags(uuid[]) from public, anon;
grant execute on function public.admin_order_success_story_tags(uuid[]) to authenticated;

-- A story's tags (replaces them).
create or replace function public.admin_set_success_story_tags(story uuid, tags uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  if not exists (select 1 from public.success_stories where id = story) then raise exception 'Story not found'; end if;
  if cardinality(coalesce(tags, '{}')) > 8 then raise exception 'Up to 8 tags'; end if;
  delete from public.success_story_tag_links where story_id = story;
  insert into public.success_story_tag_links (story_id, tag_id)
  select story, t.id from public.success_story_tags t where t.id = any (coalesce(tags, '{}'))
  on conflict do nothing;
end; $$;
revoke execute on function public.admin_set_success_story_tags(uuid, uuid[]) from public, anon;
grant execute on function public.admin_set_success_story_tags(uuid, uuid[]) to authenticated;

-- Pushes: a new story or a reply goes to the team (their Requests and Replies
-- switches); the team's answer goes to the person. Never blocks the change.
create or replace function private.push_success_story()
returns trigger language plpgsql security definer set search_path = '' as $$
declare to_user jsonb := jsonb_build_object('type', 'story', 'tag', 'story-' || new.id::text, 'channel', 'reminders', 'goal', new.goal_key);
declare to_team jsonb := jsonb_build_object('type', 'admin_story', 'tag', 'admin-stories', 'channel', 'admin-hub');
declare ask text;
begin
  if tg_op = 'INSERT' then
    if new.status = 'waiting' then
      perform private.push_admins('requests', new.user_id, 'New success story',
        private.push_handle(new.user_id) || ' shared their story: ' || new.exam || '.', to_team);
    end if;
    return null;
  end if;
  if new.status is not distinct from old.status then return null; end if;
  if new.status = 'waiting' and old.status = 'expired' then
    perform private.push_admins('requests', new.user_id, 'New success story',
      private.push_handle(new.user_id) || ' sent their story again: ' || new.exam || '.', to_team);
  elsif new.status = 'waiting' and old.status = 'asked' then
    perform private.push_admins('replies', new.user_id, 'Success story reply',
      private.push_handle(new.user_id) || ' answered about their story.', to_team);
  elsif new.status = 'asked' then
    select nullif(m.body, '') into ask from public.success_story_messages m where m.story_id = new.id and m.from_staff order by m.id desc limit 1;
    perform private.dispatch_push(array[new.user_id], 'Your story needs a small change',
      coalesce(left(ask, 110) || ' ', '') || 'Tap to reply.', to_user);
  elsif new.status = 'published' then
    perform private.dispatch_push(array[new.user_id], 'Your story is live',
      'Thank you. It''s in Success stories now, for others to read.', to_user);
  elsif new.status = 'declined' then
    perform private.dispatch_push(array[new.user_id], 'About your success story',
      'YouDO couldn''t publish it. Tap to see why.', to_user);
  end if;
  return null;
exception when others then
  raise warning 'push_success_story skipped: %', sqlerrm;
  return null;
end; $$;
revoke all on function private.push_success_story() from public, anon, authenticated;

drop trigger if exists trg_push_success_story on public.success_stories;
create trigger trg_push_success_story after insert or update of status on public.success_stories
  for each row execute function private.push_success_story();

commit;
