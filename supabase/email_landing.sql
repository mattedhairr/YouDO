-- Did our email reach the Inbox? Safe to re-run; apply after admin_email.sql
-- (scripts/supabase-setup-order.mjs).
--
-- While YouDO's emails may still land in Gmail's Spam, people we emailed in the
-- last 14 days see a card on Today asking where it landed: Inbox, Spam or Not
-- found (✕ skips it). Spam asks them to tap "Not spam". Each answer is kept once
-- per email and person. The owner turns the card on or off in Admin Hub → Email,
-- where staff see the answers for the last 30 days and for each email.

create table if not exists public.email_landing_settings (
  id smallint primary key default 1 check (id = 1),
  ask boolean not null default true,
  updated_at timestamptz not null default pg_catalog.now()
);
insert into public.email_landing_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.email_landing (
  send_id uuid not null references public.email_sends (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  answer text not null check (answer in ('inbox', 'spam', 'missing', 'skipped')),
  answered_at timestamptz not null default pg_catalog.now(),
  primary key (send_id, user_id)
);
create index if not exists email_landing_answered on public.email_landing (answered_at);

alter table public.email_landing_settings enable row level security;
alter table public.email_landing enable row level security;
revoke all on public.email_landing_settings, public.email_landing from public, anon, authenticated;

-- The newest email this person got in the last 14 days and hasn't answered yet,
-- or null (also while the card is turned off). Never their own send.
create or replace function public.email_landing_ask()
returns jsonb language sql stable security definer set search_path = '' as $$
  select pg_catalog.jsonb_build_object('send_id', s.id, 'subject', s.subject, 'sent_at', r.sent_at)
  from public.email_recipients r
  join public.email_sends s on s.id = r.send_id
  where r.user_id = auth.uid() and r.status = 'sent'
    and r.sent_at > pg_catalog.now() - interval '14 days'
    and s.sent_by is distinct from auth.uid()
    and (select ask from public.email_landing_settings where id = 1)
    and not exists (select 1 from public.email_landing l where l.send_id = r.send_id and l.user_id = r.user_id)
  order by r.sent_at desc limit 1;
$$;

create or replace function public.answer_email_landing(send uuid, answer text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if answer not in ('inbox', 'spam', 'missing', 'skipped') then raise exception 'Unknown answer'; end if;
  if not exists (select 1 from public.email_recipients r
      where r.send_id = send and r.user_id = auth.uid() and r.status = 'sent') then
    raise exception 'This email was not sent to you';
  end if;
  insert into public.email_landing (send_id, user_id, answer) values (send, auth.uid(), answer)
    on conflict (send_id, user_id) do update set answer = excluded.answer, answered_at = pg_catalog.now();
end; $$;

-- Admin Hub → Email: the switch, the last 30 days and each email's answers (✕ is not an answer).
create or replace function public.admin_email_landing()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_community_admin() then raise exception 'Admin required' using errcode = '42501'; end if;
  return pg_catalog.jsonb_build_object(
    'ask', (select ask from public.email_landing_settings where id = 1),
    'days30', (select pg_catalog.jsonb_build_object(
        'inbox', count(*) filter (where answer = 'inbox'),
        'spam', count(*) filter (where answer = 'spam'),
        'missing', count(*) filter (where answer = 'missing'))
      from public.email_landing where answered_at > pg_catalog.now() - interval '30 days'),
    'sends', coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'send_id', send_id, 'inbox', inbox, 'spam', spam, 'missing', missing))
      from (select send_id,
          count(*) filter (where answer = 'inbox') as inbox,
          count(*) filter (where answer = 'spam') as spam,
          count(*) filter (where answer = 'missing') as missing
        from public.email_landing where answer <> 'skipped' group by send_id) x), '[]'::jsonb)
  );
end; $$;

create or replace function public.owner_set_email_landing_ask(ask boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_community_owner() then raise exception 'Owner required' using errcode = '42501'; end if;
  update public.email_landing_settings set ask = coalesce(owner_set_email_landing_ask.ask, true), updated_at = pg_catalog.now() where id = 1;
  insert into public.community_audit_log (admin_id, action, reason)
    values (auth.uid(), 'email.landing', case when owner_set_email_landing_ask.ask then 'Asking people to check Spam' else 'Stopped asking people to check Spam' end);
end; $$;

revoke execute on function public.email_landing_ask() from public, anon;
revoke execute on function public.answer_email_landing(uuid, text) from public, anon;
revoke execute on function public.admin_email_landing() from public, anon;
revoke execute on function public.owner_set_email_landing_ask(boolean) from public, anon;
grant execute on function public.email_landing_ask() to authenticated;
grant execute on function public.answer_email_landing(uuid, text) to authenticated;
grant execute on function public.admin_email_landing() to authenticated;
grant execute on function public.owner_set_email_landing_ask(boolean) to authenticated;
