// Isolated PostgreSQL checks for success_stories.sql: sharing a story, the
// team's review (approve, ask for a change, decline), the screenshots' store,
// the page, tags and the pushes. Every person here is made up.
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
const sent = async () => { await db.exec('reset role'); return rows('select body from net.calls order by id'); };
const clear = async () => { await db.exec('reset role'); await db.exec('delete from net.calls'); };

const story = (n, extra = {}) => ({
  goal_key: 'goal-' + n, first_name: 'Rohan', exam: 'UPSC CSE 2027', focus_minutes: 24720, days: 96, best_streak: 41, streak_min_bar: 4, streak_max_bar: 6,
  line: 'Mornings were my best time.',
  plan: [{ t: 'GS Paper I', c: [{ t: 'Modern History', c: [{ t: 'Read' }, { t: 'Notes' }] }, { t: 'Art & Culture' }] }, { t: 'Essay practice' }],
  ...extra,
});
const submit = async (payload) => (await one('select public.submit_success_story($1)', [payload]));
const review = async (sid, decision, note = '', reasons = [], exam = null, keep = true) =>
  one('select public.admin_review_success_story($1,$2,$3,$4,$5,$6)', [sid, decision, note, reasons, exam, keep]);

try {
  const harness = (await readFile(new URL('./test-full-setup-sql.mjs', import.meta.url), 'utf8')).match(/await db\.exec\(`([\s\S]*?)`\);/)[1]
    .replace(/create function net\.http_post[\s\S]*?\$\$select 1::bigint\$\$;/, '');
  await db.exec(harness);
  await db.exec(`create table net.calls(id serial primary key, body jsonb);
    create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
      returns bigint language sql as $$insert into net.calls(body) values(body) returning id$$;`);
  const load = async (name) => (await readFile(new URL(`../../supabase/${name}.sql`, import.meta.url), 'utf8'))
    .replace('create extension if not exists pgcrypto;', '')
    .replace('create extension if not exists pg_net with schema extensions;', '');
  for (const name of SUPABASE_SETUP_ORDER) await db.exec(await load(name));
  check(SUPABASE_SETUP_ORDER.indexOf('success_stories') > SUPABASE_SETUP_ORDER.indexOf('admin_hub'), 'the file is part of the full setup, after the Admin Hub');
  await db.exec(await load('success_stories'));
  check(true, 'it runs again on a full project');
  await db.query("insert into vault.decrypted_secrets values('project_url','https://example.supabase.co'),('push_webhook_secret',$1) on conflict do nothing", ['s'.repeat(64)]);

  // 1 owner, 2 admin, 3 Rohan, 4 Meera, 5 Kabir (banned), 6 a reader.
  const people = ['owner_demo', 'anjali_r', 'rohan_v', 'meera_s', 'kabir_x', 'reader_1'];
  for (let n = 1; n <= people.length; n++) {
    await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `${people[n - 1]}@example.com`]);
    await db.query('insert into public.profiles(id,username,display_name,avatar_url) values($1,$2,$3,$4) on conflict (id) do update set username=excluded.username, display_name=excluded.display_name, avatar_url=excluded.avatar_url',
      [id(n), people[n - 1], people[n - 1].split('_')[0], '🎓']);
  }
  await db.query("insert into public.community_admins(user_id,role) values($1,'owner'),($2,'admin')", [id(1), id(2)]);
  await db.query("insert into public.community_members(user_id,banned_at) values($1,now()) on conflict (user_id) do update set banned_at=now()", [id(5)]);
  await db.query("update public.profiles set is_backer=true where id=$1", [id(3)]);

  // ---- The tables and the store ----
  for (const t of ['success_stories', 'success_story_messages', 'success_story_tags', 'success_story_tag_links', 'success_story_plan_uses']) {
    check((await one('select relrowsecurity from pg_class where relname=$1', [t])) === true, `${t} has RLS`);
  }
  const bucket = (await rows("select * from storage.buckets where id='story-proofs'"))[0];
  check(bucket?.public === false, 'the screenshots bucket is private');
  check(Number(bucket.file_size_limit) === 524288 && bucket.allowed_mime_types.join() === 'image/webp,image/jpeg,image/png', 'small pictures only');

  await as(3);
  await fails('select * from public.success_stories', [], 'the app can\'t read the stories table directly');
  await db.query("insert into storage.objects(bucket_id,name) values('story-proofs',$1),('story-proofs',$2)", [`${id(3)}/a.webp`, `${id(3)}/b.webp`]);
  await fails("insert into storage.objects(bucket_id,name) values('story-proofs',$1)", [`${id(4)}/x.webp`], 'nobody uploads into someone else\'s folder');
  await as(4);
  check(Number(await one("select count(*) from storage.objects where bucket_id='story-proofs'")) === 0, 'other people can\'t see your screenshots');
  await db.query("delete from storage.objects where bucket_id='story-proofs'");
  await as(2);
  check(Number(await one("select count(*) from storage.objects where bucket_id='story-proofs'")) === 2, 'an admin can open them');
  await as(1);
  check(Number(await one("select count(*) from storage.objects where bucket_id='story-proofs'")) === 2, 'the owner too');

  // ---- Sharing ----
  await as(null);
  await fails('select public.submit_success_story($1)', [story(1)], 'signed out, nothing can be shared');
  await as(5);
  await fails('select public.submit_success_story($1)', [story(1)], 'a banned person can\'t share');
  await as(3);
  let msg = await fails('select public.submit_success_story($1)', [story(1, { rank: 318 })], 'a rank needs screenshots');
  check(msg.includes('1 or 2'), 'and says so');
  await fails('select public.submit_success_story($1)', [story(1, { rank: 318, proofs: [`${id(3)}/a.webp`, `${id(3)}/b.webp`, `${id(3)}/c.webp`] })], 'no more than 2 screenshots');
  await fails('select public.submit_success_story($1)', [story(1, { rank: 318, proofs: [`${id(4)}/a.webp`] })], 'screenshots must be in your own folder');
  await fails('select public.submit_success_story($1)', [story(1, { rank: 318, proofs: [`${id(3)}/../x.webp`] })], 'no climbing out of it');
  await fails('select public.submit_success_story($1)', [story(1, { proofs: [`${id(3)}/a.webp`] })], 'screenshots only go with a rank');
  await fails('select public.submit_success_story($1)', [story(1, { first_name: ' ' })], 'a name is needed');
  await fails('select public.submit_success_story($1)', [story(1, { exam: 'x'.repeat(61) })], 'the exam has a length limit');
  await fails('select public.submit_success_story($1)', [story(1, { line: 'x'.repeat(121) })], 'the line has a length limit');
  await fails('select public.submit_success_story($1)', [story(1, { plan: [{ t: 'x'.repeat(40001) }] })], 'the plan has a size limit');
  await fails('select public.submit_success_story($1)', [story(1, { rank: 0, proofs: [`${id(3)}/a.webp`] })], 'a rank starts at 1');
  await fails('select public.submit_success_story($1)', [story(1, { streak_min_bar: 30 })], 'a daily bar stays within a day');

  await clear();
  await as(3);
  let res = await submit(story(1, { rank: 318, proofs: [`${id(3)}/a.webp`], result_name: 'Rohan Verma' }));
  const sid = res.story.id;
  check(res.story.status === 'waiting' && res.story.rank === 318 && res.story.has_plan === true && res.removed.length === 0, 'a story with a rank is sent and waits');
  let calls = await sent();
  check(calls.length === 1 && calls[0].body.userIds.slice().sort().join() === [id(1), id(2)].join() && calls[0].body.title === 'New success story', 'the team gets a push');
  check(calls[0].body.body === 'rohan shared their story: UPSC CSE 2027.' && calls[0].body.data.type === 'admin_story' && calls[0].body.data.channel === 'admin-hub', 'it says who and opens the Admin Hub');

  await clear();
  await as(3);
  res = await submit(story(1, { rank: 318, proofs: [`${id(3)}/b.webp`], result_name: 'Rohan Verma', line: 'Mornings.' }));
  check(res.story.id === sid && res.story.line === 'Mornings.' && res.removed.join() === `${id(3)}/a.webp`, 'editing while it waits keeps one story and returns the screenshot no longer used');
  check((await sent()).length === 0, 'an edit while waiting pushes nothing');
  await as(4);
  await submit(story(1, { first_name: 'Meera', exam: 'NEET 2027', plan: null }));
  check(true, 'two people can share stories for their own goals');
  await as(3);
  await submit(story(2));
  await submit(story(3));
  await fails('select public.submit_success_story($1)', [story(4)], 'at most 3 stories wait at once');
  await db.query('select public.withdraw_success_story((select (s->>\'id\')::uuid from jsonb_array_elements(public.my_success_stories()->\'stories\') s where s->>\'goal_key\'=\'goal-3\'))');
  check((await one('select jsonb_array_length(public.my_success_stories()->\'stories\')')) === 2, 'a request can be taken back');

  // ---- The team's list ----
  await as(3);
  await fails('select public.admin_success_stories()', [], 'only the team sees requests');
  await as(2);
  let list = await one('select public.admin_success_stories()');
  let mine = list.stories.find((s) => s.id === sid);
  check(list.stories.length === 3 && mine.result_name === 'Rohan Verma' && mine.proofs.join() === `${id(3)}/b.webp`, 'the team sees each request with its screenshots and the name on the result');
  check(mine.username === 'rohan_v' && mine.is_backer === true && mine.plan_counts.parts === 2 && mine.plan_counts.items === 2 && Array.isArray(mine.plan), 'with who sent it and the plan');
  check(!JSON.stringify(list).includes('@example.com'), 'no emails');

  // ---- Ask for a change ----
  await clear();
  await as(2);
  await fails('select public.admin_review_success_story($1,$2,$3,$4,$5,$6)', [sid, 'ask', '', [], null, true], 'asking needs a reason or a note');
  await review(sid, 'ask', "The screenshot doesn't show your name.", ['Name not visible']);
  calls = await sent();
  check(calls.length === 1 && calls[0].body.userIds.join() === id(3) && calls[0].body.title === 'Your story needs a small change', 'the person gets a push');
  check(calls[0].body.body === "The screenshot doesn't show your name. Tap to reply." && calls[0].body.data.type === 'story' && calls[0].body.data.goal === 'goal-1', 'with the team\'s note and their goal');
  await as(3);
  let my = (await one('select public.my_success_stories()')).stories.find((s) => s.id === sid);
  check(my.status === 'asked' && my.proofs.length === 1 && my.messages.length === 1 && my.messages[0].reasons.join() === 'Name not visible', 'everything is kept, with the team\'s message');
  check(my.messages[0].author === null && my.messages[0].from_staff === true, 'the person never sees which admin wrote');
  await as(1);
  await db.exec('reset role');
  check(Number(await one("select count(*) from public.community_audit_log where action='story.asked' and admin_id=$1", [id(2)])) === 1, 'it is in the activity log');

  await clear();
  await as(3);
  my = await one('select public.reply_success_story($1,$2)', [sid, 'My YouDO name is Rohan; the result says Rohan Verma.']);
  check(my.status === 'waiting' && my.messages.length === 2 && my.messages[1].from_staff === false, 'a reply sends it back to the team');
  calls = await sent();
  check(calls.length === 1 && calls[0].body.title === 'Success story reply' && calls[0].body.userIds.slice().sort().join() === [id(1), id(2)].join(), 'and pushes to the team');
  await as(2);
  mine = (await one('select public.admin_success_stories()')).stories.find((s) => s.id === sid);
  check(mine.messages[0].author === 'anjali' && mine.messages[1].kind === 'reply', 'the team sees who wrote what');

  // Ask again, then the person edits and sends again.
  await review(sid, 'ask', 'Add the page with your name.', []);
  await as(3);
  res = await submit(story(1, { rank: 318, proofs: [`${id(3)}/b.webp`, `${id(3)}/a.webp`], result_name: 'Rohan Verma', reply: 'Added page 2.' }));
  check(res.story.status === 'waiting' && res.story.proofs.length === 2 && res.story.messages.at(-1).body === 'Added page 2.', 'sending again with changes adds the reply');

  // ---- Approve ----
  await clear();
  await as(2);
  res = await review(sid, 'approve', '', [], 'UPSC CSE 2027 (Prelims + Mains)');
  check(res.removed.slice().sort().join() === [`${id(3)}/a.webp`, `${id(3)}/b.webp`].join(), 'approving returns both screenshots to delete');
  await db.exec('reset role');
  const row = (await rows('select * from public.success_stories where id=$1', [sid]))[0];
  check(row.status === 'published' && row.rank_checked === true && row.proofs.length === 0 && row.result_name === null, 'it is published with the rank checked, and the screenshots and the name on the result are gone');
  check(row.exam === 'UPSC CSE 2027 (Prelims + Mains)', 'the team can correct the exam');
  calls = await sent();
  check(calls.length === 1 && calls[0].body.title === 'Your story is live' && calls[0].body.userIds.join() === id(3), 'the person hears it is live');
  await as(2);
  await fails('select public.admin_review_success_story($1,$2,$3,$4,$5,$6)', [sid, 'decline', '', [], null, true], 'a decided story can\'t be decided again');
  await as(3);
  await fails('select public.submit_success_story($1)', [story(1)], 'a published story can\'t be changed');

  // ---- The page ----
  await as(6);
  let pg = await one('select public.success_stories_page()');
  check(pg.stories.length === 1 && pg.stories[0].first_name === 'Rohan' && pg.stories[0].rank === 318 && pg.stories[0].rank_checked === true, 'readers see the published story with its rank');
  check(pg.stories[0].plan.parts === 2 && pg.stories[0].is_backer === true && pg.stories[0].mine === false, 'with the plan\'s size');
  check(JSON.stringify(pg.stories[0].plan.shape) === '[2,0]', 'and its shape: the items under each part');
  check(Number(pg.stories[0].streak_min_bar) === 4 && Number(pg.stories[0].streak_max_bar) === 6 && pg.stories[0].best_streak === 41, 'and the daily bar during the best streak');
  const text = JSON.stringify(pg);
  check(!text.includes('Rohan Verma') && !text.includes('.webp') && !text.includes('rohan_v') && !text.includes('goal-1'), 'never the screenshots, the name on the result, the @username or the goal');
  check(Array.isArray(await one('select public.success_story_plan($1)', [sid])), 'readers can open the plan');
  await as(4);
  const meeraId = (await one('select public.my_success_stories()')).stories[0].id;
  await as(6);
  await fails('select public.success_story_plan($1)', [meeraId], 'but not of a story still waiting');
  await db.query('select public.count_success_story_use($1)', [sid]);
  await db.query('select public.count_success_story_use($1)', [sid]);
  await as(3);
  await db.query('select public.count_success_story_use($1)', [sid]);
  check((await one('select public.my_success_stories()')).stories.find((s) => s.id === sid).plan_uses === 1, 'each reader counts once, never the author');
  await as(null);
  await fails('select public.success_stories_page()', [], 'signed out, there is no page');
  const preview = await one('select public.success_stories_preview()');
  check(preview.total === 1 && preview.stories.length === 1 && preview.stories[0].rank === 318 && preview.stories[0].plan === undefined, 'signed out, a preview: the count and a glimpse');
  check(!JSON.stringify(preview).includes('id'), 'with no ids');

  // ---- Hide ----
  await as(2);
  await db.query('select public.admin_hide_success_story($1,true)', [sid]);
  await as(6);
  check((await one('select public.success_stories_page()')).stories.length === 0, 'a hidden story leaves the page');
  await fails('select public.success_story_plan($1)', [sid], 'and its plan');
  await as(2);
  check((await one('select public.admin_success_stories()')).stories.find((s) => s.id === sid).hidden === true, 'the team still sees it, marked hidden');
  await db.query('select public.admin_hide_success_story($1,false)', [sid]);
  await as(6);
  check((await one('select public.success_stories_page()')).stories.length === 1, 'and can show it again');

  // ---- Tags ----
  await as(3);
  await fails("select public.admin_save_success_story_tag(null,'UPSC',true)", [], 'only the team makes tags');
  await as(2);
  const upsc = await one("select public.admin_save_success_story_tag(null,'UPSC',true)");
  const first = await one("select public.admin_save_success_story_tag(null,'First attempt',true)");
  const unused = await one("select public.admin_save_success_story_tag(null,'Working student',false)");
  await fails("select public.admin_save_success_story_tag(null,'upsc',false)", [], 'no two tags with the same name');
  await db.query('select public.admin_set_success_story_tags($1,$2)', [sid, [upsc, first]]);
  await db.query('select public.admin_order_success_story_tags($1)', [[first, upsc]]);
  await as(6);
  pg = await one('select public.success_stories_page()');
  check(pg.tags.map((t) => t.label).join() === 'First attempt,UPSC', 'the page lists tags in the team\'s order, only those with stories');
  check(pg.stories[0].tags.length === 2, 'and each story\'s tags');
  await as(2);
  await db.query("select public.admin_save_success_story_tag($1,'UPSC CSE',false)", [upsc]);
  list = await one('select public.admin_success_stories()');
  check(list.tags.length === 3 && list.tags.find((t) => t.id === upsc).label === 'UPSC CSE' && list.tags.find((t) => t.id === upsc).on_top === false, 'a tag can be renamed and taken off the top');
  check(list.tags[0].id === first && Number(list.tags.find((t) => t.id === unused).stories) === 0, 'on-top tags come first, each with its count');
  await db.query('select public.admin_delete_success_story_tag($1)', [first]);
  await as(6);
  check((await one('select public.success_stories_page()')).stories[0].tags.length === 1, 'deleting a tag takes it off its stories');

  // ---- Decline ----
  await clear();
  await as(2);
  await fails('select public.admin_review_success_story($1,$2,$3,$4,$5,$6)', [meeraId, 'decline', '', [], null, true], 'a decline says why');
  await review(meeraId, 'decline', 'We couldn\'t match this story to a goal.', ['Other']);
  calls = await sent();
  check(calls.length === 1 && calls[0].body.title === 'About your success story' && calls[0].body.userIds.join() === id(4), 'a decline reaches the person');
  await as(4);
  my = (await one('select public.my_success_stories()')).stories[0];
  check(my.status === 'declined' && my.messages.at(-1).kind === 'decline' && my.messages.at(-1).body.startsWith('We couldn'), 'with the reason');
  await fails('select public.submit_success_story($1)', [story(1, { first_name: 'Meera', exam: 'NEET 2027' })], 'a decline is final for that goal');
  await fails('select public.reply_success_story($1,$2)', [meeraId, 'Please?'], 'and takes no more replies');

  // ---- Expiry after 14 days ----
  await as(3);
  const sid2 = (await one('select public.my_success_stories()')).stories.find((s) => s.goal_key === 'goal-2').id;
  await as(1);
  await review(sid2, 'ask', 'Which exam was it?', ['Exam doesn\'t match']);
  await db.exec('reset role');
  await db.query("update public.success_stories set asked_at = now() - interval '15 days', proofs = $2, rank = 5 where id=$1", [sid2, [`${id(3)}/c.webp`]]);
  await as(2);
  list = await one('select public.admin_success_stories()');
  check(list.removed.join() === `${id(3)}/c.webp` && !list.stories.some((s) => s.id === sid2), 'an unanswered request expires after 14 days, returning its screenshots');
  await as(3);
  my = (await one('select public.my_success_stories()')).stories.find((s) => s.id === sid2);
  check(my.status === 'expired' && my.proofs.length === 0, 'the person sees it closed');
  await clear();
  res = await submit(story(2));
  check(res.story.status === 'waiting', 'and can send it again');
  calls = await sent();
  check(calls.length === 1 && calls[0].body.title === 'New success story', 'which reaches the team as new');

  // ---- Withdraw a published story ----
  await as(4);
  await fails('select public.withdraw_success_story($1)', [sid], 'nobody takes down someone else\'s story');
  await as(3);
  res = await one('select public.withdraw_success_story($1)', [sid]);
  check(Array.isArray(res.removed), 'the author can take their published story down');
  await as(6);
  check((await one('select public.success_stories_page()')).stories.length === 0, 'and it is gone from the page');

  // ---- Access ----
  await db.exec('reset role');
  const fns = await rows(`select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as auth, p.prosecdef
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') and (p.proname like '%success_stor%' or p.proname in ('expire_success_stories', 'story_messages', 'my_story_json', 'public_story_json', 'story_plan_counts'))`);
  check(fns.length === 21, `all 21 functions are checked (${fns.length})`);
  for (const f of fns) {
    check(f.prosecdef === true || f.proname === 'story_plan_counts', `${f.proname} runs as security definer`);
    if (f.proname === 'success_stories_preview') check(f.anon === true, 'only the preview is open signed out');
    else check(f.anon === false, `${f.proname} is closed signed out`);
  }
  check(fns.filter((f) => f.auth && !['success_stories_preview'].includes(f.proname)).every((f) => !['expire_success_stories', 'story_messages', 'my_story_json', 'public_story_json', 'push_success_story', 'story_plan_counts'].includes(f.proname)), 'the internal helpers are closed to the app');

  // Deleting an account removes its stories.
  await db.query('delete from auth.users where id=$1', [id(3)]);
  check(Number(await one('select count(*) from public.success_stories where user_id=$1', [id(3)])) === 0, 'deleting an account removes its stories');

  console.log(`Success stories SQL: ${checks} checks passed.`);
} finally {
  await db.close();
}
