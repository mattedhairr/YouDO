// Isolated PostgreSQL checks for email_landing.sql: the "where did our email
// land" card on Today, the answers, and the owner's switch. Every person here
// is made up.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { SUPABASE_SETUP_ORDER } from '../../scripts/supabase-setup-order.mjs';

const db = new PGlite();
const id = (n) => `72000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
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
};

try {
  const harness = (await readFile(new URL('./test-full-setup-sql.mjs', import.meta.url), 'utf8')).match(/await db\.exec\(`([\s\S]*?)`\);/)[1];
  await db.exec(harness);
  const load = async (name) => (await readFile(new URL(`../../supabase/${name}.sql`, import.meta.url), 'utf8'))
    .replace('create extension if not exists pgcrypto;', '')
    .replace('create extension if not exists pg_net with schema extensions;', '');
  for (const name of SUPABASE_SETUP_ORDER) await db.exec(await load(name));
  check(SUPABASE_SETUP_ORDER.indexOf('email_landing') === SUPABASE_SETUP_ORDER.indexOf('admin_email') + 1, 'email_landing.sql runs right after admin_email.sql');
  await db.exec(await load('email_landing'));
  check(true, 'it runs again on a full project');

  // 1 owner, 2 admin, 3 Meera, 4 Ravi, 5 Kabir (not emailed).
  for (let n = 1; n <= 5; n++) await db.query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())', [id(n), `person${n}@example.com`]);
  await db.query("insert into public.community_admins(user_id,role) values($1,'owner'),($2,'admin')", [id(1), id(2)]);
  const send = async (n, subject, daysAgo, people, status = 'sent') => {
    const sid = id(100 + n);
    await db.query("insert into public.email_sends(id,sent_by,kind,audience,subject,body,created_at) values($1,$2,'note','people',$3,'Hi',now() - $4::interval)", [sid, id(1), subject, `${daysAgo} days`]);
    for (const p of people) await db.query('insert into public.email_recipients(send_id,user_id,status,sent_at) values($1,$2,$3,now() - $4::interval)', [sid, id(p), status, `${daysAgo} days`]);
    return sid;
  };
  await send(1, 'An old note', 20, [3]);
  const older = await send(2, 'Exam rooms', 5, [1, 3, 4]);
  const newest = await send(3, 'Thank you for backing YouDO', 1, [3]);
  const waiting = await send(4, 'Not sent yet', 0, [4], 'waiting');

  await as(0);
  await fails('select public.email_landing_ask()', [], 'signed out: no card');
  await fails("select public.answer_email_landing($1,'inbox')", [newest], 'signed out: no answer');
  await fails('select public.admin_email_landing()', [], 'signed out: no answers to read');

  await as(3);
  let ask = await one('select public.email_landing_ask()');
  check(ask.send_id === newest && ask.subject === 'Thank you for backing YouDO', 'the card asks about the newest email first');
  await fails('select * from public.email_landing', [], 'the answers table is closed to the app');
  await fails('select public.admin_email_landing()', [], 'a member cannot read the answers');
  await fails('select public.owner_set_email_landing_ask(false)', [], 'or turn the card off');
  await fails("select public.answer_email_landing($1,'maybe')", [newest], 'an unknown answer is refused');
  await fails("select public.answer_email_landing($1,'inbox')", [waiting], 'an email not sent to you cannot be answered');
  await db.query("select public.answer_email_landing($1,'spam')", [newest]);
  ask = await one('select public.email_landing_ask()');
  check(ask.send_id === older, 'after an answer, the next unanswered email in 14 days');
  await db.query("select public.answer_email_landing($1,'skipped')", [older]);
  check(await one('select public.email_landing_ask()') === null, 'an email over 14 days old is never asked about');

  await as(4);
  check((await one('select public.email_landing_ask()')).send_id === older, 'Ravi is asked about his own email only');
  await db.query("select public.answer_email_landing($1,'inbox')", [older]);
  await db.query("select public.answer_email_landing($1,'missing')", [older]);
  await db.exec('reset role');
  check(await one('select count(*)::int from public.email_landing where user_id = $1', [id(4)]) === 1, 'changing an answer keeps one row');
  await as(5);
  check(await one('select public.email_landing_ask()') === null, 'someone never emailed sees no card');
  await fails("select public.answer_email_landing($1,'inbox')", [older], 'and cannot answer for an email they did not get');
  await as(1);
  check(await one('select public.email_landing_ask()') === null, 'the sender is never asked about their own email');

  await as(2);
  let summary = await one('select public.admin_email_landing()');
  check(summary.ask === true, 'the card is on by default');
  check(summary.days30.inbox === 0 && summary.days30.spam === 1 && summary.days30.missing === 1, 'the last 30 days: Spam 1, Not found 1 (an answer changed counts once)');
  const per = Object.fromEntries(summary.sends.map((s) => [s.send_id, s]));
  check(per[newest].spam === 1 && per[older].missing === 1 && per[older].inbox === 0, 'answers per email; ✕ is not counted');
  await fails('select public.owner_set_email_landing_ask(false)', [], 'an admin cannot turn it off');

  await as(1);
  await db.query('select public.owner_set_email_landing_ask(false)');
  check((await one('select public.admin_email_landing()')).ask === false, 'the owner turns it off');
  check(await one("select count(*)::int from public.community_audit_log where action='email.landing'") === 1, 'the switch is in the activity log');
  await db.exec("reset role; delete from public.email_landing where user_id = '" + id(4) + "'");
  await as(4);
  check(await one('select public.email_landing_ask()') === null, 'while it is off, nobody is asked');
  await as(1);
  await db.query('select public.owner_set_email_landing_ask(true)');
  await as(4);
  check((await one('select public.email_landing_ask()')).send_id === older, 'turned back on, the card returns');

  await db.exec('reset role');
  check(await one("select count(*)::int from pg_proc where proname in ('email_landing_ask','answer_email_landing','admin_email_landing','owner_set_email_landing_ask') and prosecdef") === 4, 'all four run as security definer');

  console.log(`${checks} email landing SQL checks passed.`);
} finally {
  await db.close();
}
