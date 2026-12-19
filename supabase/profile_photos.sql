-- Supabase Snippet Name: YouDO — Profile Photos
-- Your own profile photo, and an admin's way to take down one that breaks the
-- rules. Apply after admin_hub.sql (it uses the community staff roles).
-- Safe to re-run. Run the whole query in the SQL Editor (do not save it).
--
-- The app crops the photo to a square and shrinks it (about 30 KB, WebP or
-- JPEG) before it uploads to avatars/<your user id>/<time>.webp. The bucket is
-- public so a profile picture loads like any image; only you can add, replace
-- or delete files in your own folder. Your profile then points at the file.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 262144, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists avatars_read_own on storage.objects;
create policy avatars_read_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_insert_own on storage.objects;
create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_update_own on storage.objects;
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists avatars_delete_own on storage.objects;
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Admins (and the owner) take down a photo: the person goes back to the 🎓
-- emoji on their profile and in their account, so it doesn't come back on
-- their next sign-in. Never the owner's photo. The file itself is left for
-- the person to replace; nothing points at it any more.
--
-- The person is told why: the admin picks a reason (and may add a short
-- note), kept in photo_removal_notices until the person closes the card on
-- Today or chooses another photo. One notice per person, the latest. An older
-- app that sends no reason still removes the photo; the card then says only
-- that it was removed.
create table if not exists public.photo_removal_notices (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reason text,
  note text,
  removed_at timestamptz not null default pg_catalog.now(),
  constraint photo_removal_reason check (reason is null or reason in ('unsuitable', 'not_theirs', 'contact', 'other')),
  constraint photo_removal_note check (note is null or pg_catalog.char_length(note) <= 80)
);
alter table public.photo_removal_notices enable row level security;
revoke all on table public.photo_removal_notices from public, anon, authenticated;

-- The one-argument version (v9.0) gives way to one with an optional reason and
-- note; a call with only target, from an older app, still works.
drop function if exists public.admin_remove_profile_photo(uuid);
create or replace function public.admin_remove_profile_photo(target uuid, reason text default null, note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare clean_note text := nullif(pg_catalog.btrim(coalesce(note, '')), '');
declare removed integer;
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  if public.is_community_owner(target) then raise exception 'The owner''s photo can''t be removed here' using errcode = '42501'; end if;
  if not exists (select 1 from auth.users where id = target) then raise exception 'Person not found'; end if;
  if reason is not null and reason not in ('unsuitable', 'not_theirs', 'contact', 'other') then raise exception 'Unknown reason'; end if;
  if clean_note is not null and pg_catalog.char_length(clean_note) > 80 then raise exception 'The note can be at most 80 characters'; end if;
  update public.profiles set avatar_url = '🎓', updated_at = pg_catalog.now()
    where id = target and avatar_url ~* '^https?://';
  get diagnostics removed = row_count;
  update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"avatar_url":"🎓"}'::jsonb
    where id = target and coalesce(raw_user_meta_data ->> 'avatar_url', '') ~* '^https?://';
  if removed > 0 then
    insert into public.photo_removal_notices (user_id, reason, note, removed_at)
    values (target, reason, clean_note, pg_catalog.now())
    on conflict (user_id) do update set reason = excluded.reason, note = excluded.note, removed_at = excluded.removed_at;
  end if;
  insert into public.community_audit_log(admin_id, action, target_user_id, reason)
  values (auth.uid(), 'photo.removed', target, coalesce(reason, '') || coalesce(': ' || clean_note, ''));
end; $$;
revoke execute on function public.admin_remove_profile_photo(uuid, text, text) from public, anon;
grant execute on function public.admin_remove_profile_photo(uuid, text, text) to authenticated;

-- The person's own notice, for the card on Today, or null.
create or replace function public.my_photo_notice()
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('reason', n.reason, 'note', n.note, 'removed_at', n.removed_at)
  from public.photo_removal_notices n where n.user_id = (select auth.uid());
$$;
revoke execute on function public.my_photo_notice() from public, anon;
grant execute on function public.my_photo_notice() to authenticated;

-- Closing the card (or choosing another photo) removes the person's own notice.
create or replace function public.dismiss_photo_notice()
returns void language sql security definer set search_path = '' as $$
  delete from public.photo_removal_notices where user_id = (select auth.uid());
$$;
revoke execute on function public.dismiss_photo_notice() from public, anon;
grant execute on function public.dismiss_photo_notice() to authenticated;

commit;
