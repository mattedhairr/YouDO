// Isolated PostgreSQL verification of who may send, accept and end a friendship (full_hub_rooms_setup.sql).
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const db = new PGlite();
let checks = 0;
const check = (condition, message) => { assert.ok(condition, message); checks++; };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const as = async (user) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user ? id(user) : '']);
  await db.exec(user ? 'set role authenticated' : 'set role anon');
};
const denied = async (message, sql, args = []) => {
  let failed = false;
  try { await db.query(sql, args); } catch { failed = true; }
  check(failed, message);
};
const send = (from, to, status = 'pending') =>
  db.query('insert into public.friendships(requester_id, receiver_id, status, request_message) values ($1, $2, $3, $4) returning id', [id(from), id(to), status, 'Hi']);
const accept = (request) =>
  db.query("update public.friendships set status = 'accepted', updated_at = now() where id = $1 returning id", [request]);
const status = async (request) => {
  await db.exec('reset role');
  return (await db.query('select status from public.friendships where id = $1', [request])).rows[0]?.status;
};

try {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema public, auth to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
    -- Supabase gives both roles every right on new tables; the file must narrow that itself.
    alter default privileges in schema public grant all on tables to anon, authenticated;
    create publication supabase_realtime;
  `);
  for (const name of ['user_backups', 'cloud_backup_revisions', 'public_pace', 'board_evidence', 'full_hub_rooms_setup', 'older policies', 'full_hub_rooms_setup']) {
    if (name === 'older policies') { // as the live project had them on 2026-12-21
      await db.exec(`
        create policy "Users can send friend requests" on public.friendships for insert to authenticated with check (auth.uid() = requester_id);
        create policy "Users can update received or sent friendships" on public.friendships for update to authenticated using (auth.uid() = requester_id or auth.uid() = receiver_id);
        grant all on public.friendships to anon, authenticated;
      `);
      continue;
    }
    await db.exec((await readFile(new URL(`../../supabase/${name}.sql`, import.meta.url), 'utf8')).replace('create extension if not exists pgcrypto;', ''));
  }
  await db.exec('reset role');
  await db.query('insert into auth.users values ($1), ($2), ($3), ($4)', [id(1), id(2), id(3), id(4)]);

  // Sending
  await as(1);
  const request = (await send(1, 2)).rows[0].id;
  check(request, 'a request can be sent');
  await denied('nobody can start as friends', "insert into public.friendships(requester_id, receiver_id, status) values ($1, $2, 'accepted')", [id(1), id(3)]);
  await denied('nobody can send as someone else', "insert into public.friendships(requester_id, receiver_id, status) values ($1, $2, 'pending')", [id(3), id(1)]);

  // Accepting
  check((await accept(request)).rows.length === 0, 'the sender cannot accept their own request');
  await as(3);
  check((await accept(request)).rows.length === 0, 'a stranger cannot accept it');
  check((await status(request)) === 'pending', 'it still waits for the receiver');
  await as(2);
  await denied('the receiver cannot turn it into a friendship with someone else', "update public.friendships set requester_id = $1, status = 'accepted' where id = $2", [id(3), request]);
  await denied('the note cannot be rewritten', "update public.friendships set request_message = 'x', status = 'accepted' where id = $1", [request]);
  await denied('blocked is not an answer the app gives', "update public.friendships set status = 'blocked' where id = $1", [request]);
  check((await accept(request)).rows.length === 1, 'the receiver can accept it');
  check((await accept(request)).rows.length === 0, 'accepting twice changes nothing');
  check((await status(request)) === 'accepted', 'they are friends');
  await as(null);
  await denied('signed out, nothing can be changed', "update public.friendships set status = 'accepted' where id = $1", [request]);

  // Ending: withdraw, decline, remove a friend
  await as(1);
  const second = (await send(1, 3)).rows[0].id;
  const third = (await send(1, 4)).rows[0].id;
  const gone = (request) => db.query('delete from public.friendships where id = $1 returning id', [request]);
  check((await gone(second)).rows.length === 1, 'the sender can withdraw');
  check((await send(1, 3)).rows.length === 1, 'and send again');
  await as(2);
  check((await gone(third)).rows.length === 0, 'a stranger cannot delete a request');
  await as(4);
  check((await gone(third)).rows.length === 1, 'the receiver can decline');
  await as(1);
  check((await gone(request)).rows.length === 1, 'either friend can end the friendship');

  console.log(`PASS: ${checks} isolated PostgreSQL checks for friend requests.`);
} finally {
  await db.close();
}
