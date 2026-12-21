// Isolated PostgreSQL checks for room_discover.sql: what Discover shows about
// open rooms, which rooms it leaves out, and the owner's quiet rooms with
// deleting one and the members' notice. Every person and room here is made up.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { SUPABASE_SETUP_ORDER } from '../../scripts/supabase-setup-order.mjs';

const db = new PGlite();
const id = (n) => `90000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
const one = async (sql, args = []) => Object.values((await rows(sql, args))[0])[0];
let checks = 0;
const check = (ok, label) => { assert.ok(ok, label); checks++; };
const as = async (n) => {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [n ? id(n) : '']);
  await db.exec(n ? 'set role authenticated' : 'set role anon');
};
const fails = async (sql, args, label) => {
  let error = null;
  try { await db.query(sql, args); } catch (caught) { error = caught; }
  check(error !== null, label);
  return error?.message ?? '';
};
const H = 3600000;
const now = Date.now();
const session = (n, key, endAgoMs, netMs) => db.query(
  'insert into public.room_focus_sessions(user_id, session_id, start_ms, end_ms, net_ms) values ($1,$2,$3,$4,$5)',
  [id(n), key, now - endAgoMs - netMs, now - endAgoMs, netMs],
);

try {
  const harness = (await readFile(new URL('./test-full-setup-sql.mjs', import.meta.url), 'utf8')).match(/await db\.exec\(`([\s\S]*?)`\);/)[1];
  await db.exec(harness);
  const load = async (name) => (await readFile(new URL(`../../supabase/${name}.sql`, import.meta.url), 'utf8'))
    .replace('create extension if not exists pgcrypto;', '')
    .replace('create extension if not exists pg_net with schema extensions;', '');
  for (const name of SUPABASE_SETUP_ORDER) await db.exec(await load(name));
  check(SUPABASE_SETUP_ORDER.includes('room_discover'), 'the file is part of the full setup');
  await db.exec(await load('room_discover'));
  check(true, 'it runs again on a full project');

  // 1 the owner, 2 Ravi (looking for a room), 3–5 Morning Larks, 6 GATE room, 7–10 a full room,
  // 11 a room quiet for 20 days, 12 a room quiet for 45 days, 13 an invite-only room.
  const names = ['owner_x', 'ravi_k', 'meera_s', 'arjun_up', 'priya_n', 'kavya_07', 'f1', 'f2', 'f3', 'f4', 'quiet20', 'quiet45', 'secret'];
  for (let n = 1; n <= names.length; n++) {
    await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `p${n}@example.com`]);
    await db.query('insert into public.profiles(id,username,display_name,avatar_url) values($1,$2,$3,$4) on conflict (id) do update set username=excluded.username, avatar_url=excluded.avatar_url', [id(n), names[n - 1], names[n - 1], n === 4 ? null : '🦊']);
  }
  await db.query("insert into public.community_admins(user_id, role) values ($1, 'owner')", [id(1)]);
  const room = async (r, name, owner, members, privacy = 'anyone_can_join', createdDaysAgo = 60) => {
    await db.query("insert into public.squads(id,name,description,privacy,bar_hours,allow_join_requests,created_by,created_at) values ($1,$2,'🌅',$3,4,true,$4, now() - ($5 || ' days')::interval)", [id(r), name, privacy, id(owner), String(createdDaysAgo)]);
    for (const m of [owner, ...members]) await db.query("insert into public.squad_members(squad_id,user_id,role,status) values ($1,$2,$3,'accepted') on conflict (squad_id,user_id) do nothing", [id(r), id(m), m === owner ? 'admin' : 'member']);
  };
  await room(101, 'Morning Larks', 3, [4, 5]);
  await room(102, 'GATE CS 2027', 6, []);
  await room(103, 'Full house', 7, [8, 9, 10]);
  await room(104, 'Quiet 20', 11, []);
  await room(105, 'Quiet 45', 12, []);
  await room(106, 'Secret', 13, [], 'invite_only');
  await room(109, 'Pair', 6, [5]);
  await db.query('update public.squads set member_limit=2 where id=$1', [id(109)]);
  await room(107, 'Brand new', 2, [], 'anyone_can_join', 1);
  await db.query("delete from public.squad_members where squad_id=$1", [id(107)]);
  await db.query("insert into public.squad_members(squad_id,user_id,role,status) values ($1,$2,'admin','accepted')", [id(107), id(13)]);
  // A room Ravi asked to join stays out of his Discover, as before.
  await room(108, 'Asked', 13, []);
  await db.query("insert into public.squad_members(squad_id,user_id,role,status) values ($1,$2,'member','pending')", [id(108), id(2)]);

  // Morning Larks: 5h yesterday by 3, 4h yesterday by 4, 1h today by 5; 3 studying now.
  await session(3, 'a', 24 * H, 5 * H);
  await session(4, 'b', 25 * H, 4 * H);
  await session(5, 'c', 1 * H, 1 * H);
  await db.query("insert into public.focus_status(user_id,state,started_at,updated_at) values ($1,'focusing',now() - interval '20 minutes',now() - interval '20 minutes')", [id(3)]);
  // GATE: studied 3 hours ago.
  await session(6, 'd', 3 * H, 2 * H);
  // Quiet 20: last focus 20 days ago; Quiet 45: last stop 45 days ago (only the status row is left).
  await session(11, 'e', 20 * 24 * H, H);
  await db.query("insert into public.focus_status(user_id,state,updated_at) values ($1,'idle',now() - interval '45 days')", [id(12)]);

  await as(0);
  await fails("select public.discover_rooms('UTC')", [], 'signed-out visitors can’t call it');
  await as(2);
  await fails("select public.discover_rooms('Not/AZone')", [], 'a made-up time zone is refused');
  // A zone where it is about 2 pm now, so yesterday's sessions never cross midnight whatever the hour.
  const offset = 14 - new Date().getUTCHours();
  const zone = offset === 0 ? 'UTC' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
  const list = await one(`select public.discover_rooms('${zone}')`);
  const byName = new Map(list.map((r) => [r.name, r]));
  check(byName.has('Morning Larks') && byName.has('GATE CS 2027'), 'open rooms with recent study are listed');
  check(!byName.has('Full house') && !byName.has('Pair'), 'a full room is left out, also one made for 2');
  check(byName.get('GATE CS 2027').member_limit === 4, 'it says how many the room holds');
  check(!byName.has('Quiet 20') && !byName.has('Quiet 45'), 'rooms with no study for 14+ days are left out');
  check(!byName.has('Secret'), 'invite-only rooms are left out');
  check(!byName.has('Asked'), 'a room you asked to join is left out');
  check(byName.has('Brand new'), 'a new room with no study yet is listed');
  check(list[0].name === 'Morning Larks', 'a room with someone studying comes first');
  const larks = byName.get('Morning Larks');
  check(larks.member_count === 3, 'it counts the accepted members');
  check(larks.faces.length === 3 && larks.faces[0] === '🦊' && larks.faces.includes(null), 'pictures only, the room admin first, null without one');
  check(!JSON.stringify(larks).includes('meera_s') && !JSON.stringify(larks).includes(id(3)), 'no names or ids of members');
  check(Number(larks.studying) === 1, 'one studying now');
  check(larks.day_ms.length === 7, 'seven days, oldest first');
  const yesterday = Number(larks.day_ms[5]);
  check(Math.abs(yesterday - (9 * H) / 3) < H / 2, 'a day is the room’s focus per member (about 3h)');
  check(larks.last_active_at !== null, 'last active is known');
  const gate = byName.get('GATE CS 2027');
  check(Number(gate.studying) === 0 && Date.now() - Date.parse(gate.last_active_at) > 2 * H, 'GATE: nobody now, last studied hours ago');
  check(byName.get('Brand new').last_active_at === null, 'a room nobody studied in has no last active');

  // Old apps still work.
  const old = await rows('select name from public.discover_squads()');
  check(old.some((r) => r.name === 'Full house'), 'discover_squads is unchanged for older apps');

  // Quiet rooms: owner only.
  await fails('select public.owner_quiet_rooms(30)', [], 'a member can’t list quiet rooms');
  await fails('select public.owner_delete_quiet_room($1)', [id(105)], 'a member can’t delete a room');
  await as(1);
  const quiet = await one('select public.owner_quiet_rooms(30)');
  const quietNames = quiet.map((r) => r.name);
  check(quietNames.includes('Quiet 45'), 'a room quiet for 45 days is listed');
  check(!quietNames.includes('Quiet 20') && !quietNames.includes('Morning Larks'), 'rooms used in the last 30 days are not');
  check((await one('select public.owner_quiet_rooms(5)')).length === quiet.length, 'never fewer than 30 days');
  const q45 = quiet.find((r) => r.name === 'Quiet 45');
  check(q45.quiet_days >= 44 && q45.member_count === 1 && q45.usernames[0] === 'quiet45', 'its quiet days, members and usernames');
  await fails('select public.owner_delete_quiet_room($1)', [id(104)], 'a room used in the last 30 days can’t be deleted');
  check(await one('select public.owner_delete_quiet_room($1)', [id(105)]) === 1, 'deleting tells how many members were told');
  await db.exec('reset role');
  check(Number(await one('select count(*) from public.squads where id=$1', [id(105)])) === 0, 'the room is gone');
  check(Number(await one("select count(*) from public.community_audit_log where action='room.deleted' and reason like 'Quiet 45%'")) === 1, 'it is in the activity log');
  await as(1);
  await fails('select public.owner_delete_quiet_room($1)', [id(105)], 'deleting twice says it is gone');

  // The member's notice.
  await as(12);
  const notices = await one('select public.my_room_notices()');
  check(notices.length === 1 && notices[0].room_name === 'Quiet 45' && notices[0].quiet_days >= 44, 'the member sees the notice');
  await as(2);
  check((await one('select public.my_room_notices()')).length === 0, 'nobody else sees it');
  await db.query('select public.dismiss_room_notice($1)', [notices[0].id]);
  await as(12);
  check((await one('select public.my_room_notices()')).length === 1, 'someone else can’t dismiss it');
  await db.query('select public.dismiss_room_notice($1)', [notices[0].id]);
  check((await one('select public.my_room_notices()')).length === 0, 'dismissed, it goes');
  await fails('select * from public.room_closed_notices', [], 'the app can’t read the table directly');

  console.log(`room_discover.sql: ${checks} checks passed`);
} finally {
  await db.close();
}
