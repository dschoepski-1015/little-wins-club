// Tries the goal maths, the weekly reset and the privacy rules against a local Supabase.
//   npx supabase start && npm run test:rules
// Everything runs in one transaction that is rolled back, with a pretend clock.
import pg from 'pg'
import { randomUUID as id } from 'node:crypto'
import assert from 'node:assert/strict'

const db = new pg.Client(process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres')
await db.connect()
const q = async (sql, args) => (await db.query(sql, args)).rows
const one = async (sql, args) => Object.values((await q(sql, args))[0] ?? {})[0]
let passed = 0
const failures = []
async function test(name, fn) {
  await q('savepoint t')
  try { await fn(); passed++; console.log('  ok ', name) }
  catch (e) { failures.push(name); console.log('FAIL ', name, '\n      ', e.message.split('\n').slice(0, 8).join('\n       ')); await q('rollback to savepoint t') }
  await admin()
}
const admin = () => q('reset role')
async function as(user) {
  await admin()
  await q(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(user ? { sub: user, role: 'authenticated' } : { role: 'anon' })])
  await q(`set local role ${user ? 'authenticated' : 'anon'}`)
}
const clock = async t => { await admin(); await q(`select set_config('test.now', $1, true)`, [t]) }
async function refuses(sql, args, why) {
  await q('savepoint r')
  let msg = null
  try { await q(sql, args) } catch (e) { msg = e.message }
  await q('rollback to savepoint r')
  assert.ok(msg, `should have been refused: ${sql}`)
  if (why) assert.match(msg, why)
}
const goal = (o = {}) => ({ goal_name: 'Move', goal_type: 'workout_minutes', target_value: 150, unit: 'minutes', frequency: 'weekly', ring_position: 1, ring_color: 'lavender', active: true, ...o })
const setGoals = (...g) => q('select save_goals($1)', [JSON.stringify(g)])
const log = async (o = {}) => { const a = id(); const r = await one('select save_activity($1)', [{ id: a, is_new: true, activity_type: 'strength', activity_date: '2026-03-03T18:00:00Z', duration_minutes: 30, confirmed: true, ...o }]); return { id: a, ...r } }
const home = () => one('select home()')
const kinds = r => r.celebrations.map(c => c.kind + (c.milestone ? ':' + c.milestone : ''))

await q('begin')
await q(`create or replace function private.clock() returns timestamptz language sql stable set search_path = '' as $$ select coalesce(nullif(current_setting('test.now', true), '')::timestamptz, now()) $$`)
await q('delete from auth.users')
await q('delete from private.invites')
const A = id(), B = id(), C = id()
const invite = async (code, exp = '1 day') => q(`insert into private.invites (code_hash, expires_at) values (private.hash_code($1), now() + $2::interval)`, [code, exp])
const signup = (u, name, tz, code) => q(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [u, `${name}@test.dev`, { display_name: name, timezone: tz, invite_code: code }])

console.log('Getting in')
await test('no account without an invitation', async () => {
  await refuses(`insert into auth.users (id, email) values ($1, 'x@test.dev')`, [C], /invite_needed/)
  await invite('OLD', '-1 day'); await refuses(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'x@test.dev', '{"invite_code":"OLD"}')`, [C], /invite_needed/)
})
await invite('ONE'); await signup(A, 'Ana', 'America/Chicago', 'ONE')
await test('a code works once', () => refuses(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'x@test.dev', '{"invite_code":"ONE"}')`, [C], /invite_needed/))
await test('a bestie can be invited, and only the newest link works', async () => {
  await as(A); const first = await one('select create_invite()'); const code = await one('select create_invite()')
  await as(null); assert.equal((await one('select invite_status($1)', [first])).ok, false); assert.deepEqual(await one('select invite_status($1)', [code]), { ok: true, from: 'Ana' })
  await admin(); await signup(B, 'Bea', 'America/Los_Angeles', code)
  assert.equal(await one('select status from friendship'), 'active')
})
await test('there is no third seat', async () => { await invite('THREE'); await refuses(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'x@test.dev', '{"invite_code":"THREE"}')`, [C], /club_full/) })
await test('a recovery code works once, for its own email', async () => {
  await as(A); const code = await one('select new_recovery_code()'); await admin()
  assert.equal(await one('select use_recovery_code($1, $2)', ['bea@test.dev', code]), null)
  assert.equal(await one('select use_recovery_code($1, $2)', ['ANA@test.dev', code.toLowerCase()]), A)
  assert.equal(await one('select use_recovery_code($1, $2)', ['ana@test.dev', code]), null)
})

console.log('Goal maths')
// Tuesday 3 March 2026, noon in Chicago. The week began Sunday 1 March.
await clock('2026-03-03T18:30:00Z'); await as(A)
await test('one activity counts toward every goal it fits, once each', async () => {
  await setGoals(goal(), goal({ goal_name: 'Gym', goal_type: 'gym_sessions', target_value: 3, unit: 'sessions', ring_position: 2 }), goal({ goal_name: 'Steps', goal_type: 'steps', target_value: 7000, unit: 'steps', frequency: 'daily', ring_position: 3 }),
    goal({ goal_name: 'Days', goal_type: 'active_days', target_value: 4, unit: 'days', ring_position: null }))
  await log({ at_gym: true, duration_minutes: 45 }); await log({ activity_type: 'walking', activity_date: '2026-03-03T14:00:00Z', duration_minutes: 30, steps: 3000 })
  const g = Object.fromEntries((await home()).me.goals.map(x => [x.goal_name, x]))
  assert.equal(g.Move.current_value, 75); assert.equal(g.Move.completion_percentage, 50)
  assert.equal(g.Gym.current_value, 1); assert.equal(g.Gym.completion_percentage, 33)
  assert.equal(g.Days.current_value, 1); assert.equal(g.Steps.today_value, 3000); assert.equal(g.Steps.today_percentage, 42)
})
await test("a day's step total and a walk's steps are not added together", async () => {
  await q(`select save_daily_steps('2026-03-03', 8000)`)
  const s = (await home()).me.goals.find(x => x.goal_name === 'Steps')
  assert.equal(s.today_value, 8000); assert.equal(s.current_value, 1); assert.equal(s.completion_percentage, 20)
  await q(`select save_daily_steps('2026-03-03', 2000)`); assert.equal((await home()).me.goals.find(x => x.goal_name === 'Steps').today_value, 3000)
})
await test('rings go past 100%', async () => { await log({ duration_minutes: 200, activity_date: '2026-03-02T18:00:00Z' }); assert.equal((await home()).me.goals[0].completion_percentage, 183) })
await test('the day is decided by local time', async () => {
  const r = await log({ activity_type: 'yoga', activity_date: '2026-03-03T04:30:00Z' }) // 10:30pm Monday in Chicago
  assert.equal(await one('select local_date::text from activity_logs where id = $1', [r.id]), '2026-03-02')
})
await test('editing and deleting change the totals', async () => {
  const before = (await home()).me.goals[0].current_value
  const r = await log({ activity_type: 'pilates', duration_minutes: 10 }); assert.equal((await home()).me.goals[0].current_value, before + 10)
  await log({ id: r.id, is_new: false, activity_type: 'pilates', duration_minutes: 25 }); assert.equal((await home()).me.goals[0].current_value, before + 25)
  await q('select delete_activity($1)', [r.id]); assert.equal((await home()).me.goals[0].current_value, before)
})
await test('custom goals add up and can be taken back', async () => {
  const goals = (await home()).me.goals.map(g => g); await setGoals(...goals, goal({ goal_name: 'Water', goal_type: 'custom', target_value: 8, unit: 'glasses', frequency: 'daily', ring_position: null }))
  const w = (await home()).me.goals.find(x => x.goal_name === 'Water')
  await q('select add_custom_progress($1, 3)', [w.id]); await q('select add_custom_progress($1, -1)', [w.id])
  assert.equal((await home()).me.goals.find(x => x.goal_name === 'Water').today_value, 2)
  await refuses('select add_custom_progress($1, -5)', [w.id])
})
await test('silly numbers are refused', async () => {
  await refuses('select save_goals($1)', [JSON.stringify([goal({ target_value: 0 })])]); await refuses('select save_goals($1)', [JSON.stringify([goal({ goal_type: 'active_days', target_value: 9 })])])
  await refuses('select save_goals($1)', [JSON.stringify([goal(), goal()])])
  await refuses('select save_activity($1)', [{ id: id(), is_new: true, activity_type: 'yoga', activity_date: '2026-03-20T00:00:00Z' }], /hasn.t happened/)
})

console.log('Duplicates')
await test('a double tap saves once', async () => {
  const r = await log({ activity_type: 'mobility' }); await log({ id: r.id, activity_type: 'mobility' })
  assert.equal(+await one(`select count(*) from activity_logs where activity_type = 'mobility'`), 1)
})
await test('a look-alike asks first', async () => {
  const p = { id: id(), is_new: true, activity_type: 'mobility', activity_date: '2026-03-03T18:10:00Z', duration_minutes: 30 }
  assert.equal((await one('select save_activity($1)', [p])).status, 'possible_duplicate')
  assert.equal((await one('select save_activity($1)', [{ ...p, confirmed: true }])).status, 'saved')
})

console.log('Celebrations')
await test('steps up the ring, once each, and takes back what a correction undoes', async () => {
  await as(B); await setGoals(goal({ target_value: 100 }))
  const a = await log({ duration_minutes: 30 }); assert.deepEqual(kinds(a).filter(k => k.startsWith('ring')), ['ring_progress:25']); assert.ok(kinds(a).includes('milestone:1')); assert.ok(kinds(a).includes('together'))
  const b = await log({ activity_type: 'yoga', duration_minutes: 80 }); assert.ok(kinds(b).includes('goal_completed:100')); assert.ok(kinds(b).includes('record'))
  const again = await log({ activity_type: 'cycling', duration_minutes: 10 }); assert.deepEqual(kinds(again), ['activity'])
  await log({ id: b.id, is_new: false, activity_type: 'yoga', duration_minutes: 8 })
  assert.equal(+await one(`select count(*) from celebrations where user_id = $1 and kind in ('goal_completed', 'record')`, [B]), 0)
})
await test('an old entry does not make news', async () => { assert.deepEqual(kinds(await log({ activity_type: 'hiking', activity_date: '2026-02-01T18:00:00Z', duration_minutes: 20 })), []) })
await test('swapping what a ring counts keeps the old goal and its progress', async () => {
  const g = (await home()).me.goals[0]; await setGoals({ ...g, goal_type: 'gym_sessions', target_value: 2, unit: 'sessions' })
  assert.equal(+await one('select count(*) from goal_progress where goal_id = $1 and not active and current_value > 0', [g.id]), 1); assert.equal((await home()).me.goals.length, 1)
})

console.log('Weekly reset')
await test('a midweek change keeps the original on record', async () => {
  await as(A); const goals = (await home()).me.goals; await setGoals(...goals.map(g => g.goal_name === 'Move' ? { ...g, target_value: 100 } : g))
  const g = (await home()).me.goals.find(x => x.goal_name === 'Move'); assert.equal(g.adjusted_on, '2026-03-03'); assert.equal(g.original.target_value, 150); assert.equal(g.target_value, 100)
})
await test('rings can swap places', async () => {
  const goals = (await home()).me.goals; await setGoals(...goals.map(g => ({ ...g, ring_position: { 1: 2, 2: 1, 3: 3 }[g.ring_position] ?? null })))
  assert.deepEqual((await home()).me.goals.filter(g => g.ring_position).map(g => g.goal_name), ['Gym', 'Move', 'Steps'])
})
await test('a daily target change does not re-judge earlier days', async () => {
  await clock('2026-03-05T18:00:00Z'); await as(A) // Thursday
  await q(`select save_daily_steps('2026-03-04', 7500)`); const steps = g => g.find(x => x.goal_name === 'Steps')
  assert.equal(steps((await home()).me.goals).current_value, 1)
  await setGoals(...(await home()).me.goals.map(g => g.goal_name === 'Steps' ? { ...g, target_value: 9000 } : g))
  assert.equal(steps((await home()).me.goals).current_value, 1)
})
await test('nothing resets on Saturday night, everything does on Sunday, each in their own time zone', async () => {
  await clock('2026-03-08T05:30:00Z'); await as(A); assert.equal((await home()).me.week_start, '2026-03-01') // 11:30pm Saturday in Chicago
  await clock('2026-03-08T06:30:00Z'); await as(A); const h = await home() // 12:30am Sunday in Chicago, still Saturday in LA
  assert.equal(h.me.week_start, '2026-03-08'); assert.equal(h.friend.week_start, '2026-03-01')
  assert.ok(h.me.goals.length >= 5); assert.ok(h.me.goals.every(g => +g.current_value === 0)); assert.equal(h.me.goals.find(g => g.goal_name === 'Move').target_value, 100)
})
await test('the finished week is archived with its own numbers', async () => { await as(A)
 
  const s = (await q(`select * from weekly_summaries where user_id = $1 and week_start = '2026-03-01'`, [A]))[0]; assert.ok(s.finalized_at)
  const p = (await q(`select * from goal_progress where week_start = '2026-03-01' and goal_name = 'Move'`))[0]
  assert.ok(p.finalized_at); assert.equal(+p.target_value, 100); assert.ok(+p.completion_percentage > 100)
})
await test("this week's changes leave last week alone", async () => { await as(A)
 
  const before = await q(`select goal_name, target_value, completion_percentage from goal_progress where week_start = '2026-03-01' order by 1`)
  const goals = (await home()).me.goals; const old = await one(`select id from weekly_goals where week_start = '2026-03-01' limit 1`)
  await setGoals(...goals.map(g => ({ ...g, target_value: +g.target_value * 2 > 7 && g.goal_type === 'active_days' ? 7 : +g.target_value * 2 })))
  assert.deepEqual(await q(`select goal_name, target_value, completion_percentage from goal_progress where week_start = '2026-03-01' order by 1`), before)
  await refuses('select save_goals($1)', [JSON.stringify([{ ...goals[0], id: old }])], /finished week/)
})
await test('logging late updates the finished week and says so', async () => { await as(A)
 
  const at = async () => (await q(`select current_value, recalculated_at from goal_progress where week_start = '2026-03-01' and goal_name = 'Move'`))[0]
  const b = await at(); await log({ activity_type: 'yoga', activity_date: '2026-03-07T18:00:00Z', duration_minutes: 20 }); const a = await at()
  assert.equal(+a.current_value, +b.current_value + 20); assert.ok(!b.recalculated_at && a.recalculated_at)
})
await test('running the reset again changes nothing', async () => { await as(A)
 
  const n = () => one('select count(*) from weekly_goals'); const b = await n(); await admin(); await q('select private.tick(), private.tick()'); await as(A); assert.equal(await n(), b)
})
await test('three weeks away: every week is filed, and goals are waiting', async () => {
  await clock('2026-04-01T18:00:00Z'); await as(A); const h = await home(); assert.equal(h.me.week_start, '2026-03-29'); assert.ok(h.me.goals.length)
  assert.equal(+await one(`select count(*) from weekly_summaries where user_id = $1 and finalized_at is not null`, [A]), 4)
})
await test('streaks: broken ones keep their best', async () => {
  for (const d of ['2026-03-29', '2026-03-30', '2026-03-31']) await log({ activity_date: d + 'T18:00:00Z' })
  let s = (await home()).me.streaks; assert.equal(s.days, 3)
  await clock('2026-04-03T18:00:00Z'); await as(A); s = (await home()).me.streaks; assert.equal(s.days, 0); assert.equal(s.best_days, 3); assert.equal(s.last_days, 3)
})

console.log('Privacy')
await test("a friend's home shows percentages only", async () => {
  await as(A); await log({ notes: 'secret note', activity_type: 'pilates', activity_date: '2026-04-03T15:00:00Z', duration_minutes: 37 })
  await as(B); const f = (await home()).friend; assert.deepEqual(Object.keys(f.goals[0]).sort(), ['frequency', 'goal_name', 'percentage', 'ring_color', 'ring_position', 'week_percentage'])
  assert.doesNotMatch(JSON.stringify(await home()), /secret note|pilates|"duration_minutes"/)
})
await test("no table hands over a friend's rows", async () => {
  await as(B)
  for (const t of ['activity_logs', 'weekly_goals', 'goal_versions', 'goal_progress', 'custom_goal_entries', 'weekly_summaries', 'monthly_summaries', 'personal_records', 'challenge_progress', 'message_library', 'notifications', 'reminders', 'sync_history'])
    assert.equal(+await one(`select count(*) from ${t} where user_id <> $1`, [B]), 0, t)
  assert.equal(+await one('select count(*) from profiles'), 1); assert.equal(+await one('select count(user_id) from health_connections'), 1)
  await refuses('select activity_id from celebrations'); await refuses('select dedupe_key from celebrations'); await refuses('select token_hash from health_connections')
})
await test('nobody can write around the rules', async () => {
  const a = (await admin(), await one('select id from activity_logs where user_id = $1 limit 1', [A])); await as(B)
  await refuses('select save_activity($1)', [{ id: a, is_new: false, activity_type: 'yoga', activity_date: '2026-04-01T10:00:00Z' }], /isn.t yours/)
  await refuses('select share_activity($1, true, true, true)', [a]); assert.equal(await one('select delete_activity($1)', [a]), null)
  for (const s of ['update activity_logs set shared_with_friend = true', 'insert into goal_progress default values', 'delete from messages', 'update friendship set user_two_id = null', "update profiles set id = gen_random_uuid()", 'select * from private.config', 'select private.tick()', 'select push_config()', 'select take_pushes()', "select use_recovery_code('a','b')"]) await refuses(s)
  assert.equal((await db.query(`update profiles set display_name = 'x' where id = $1`, [A])).rowCount, 0)
})
await test('strangers see nothing', async () => { await as(null); for (const t of ['profiles', 'activity_logs', 'messages', 'celebrations', 'challenges']) await refuses(`select * from ${t}`); await refuses('select home()'); await refuses('select create_invite()') })
await test('sharing shows only what was ticked, and can be undone', async () => {
  await as(A); const a = await one(`select id from activity_logs where notes = 'secret note'`); await q('select share_activity($1, true, false, false)', [a])
  await as(B); let s = (await home()).shared[0]; assert.equal(s.activity_type, 'pilates'); assert.equal(s.notes, null)
  await as(A); await q('select share_activity($1, true, true, false)', [a]); await as(B); assert.equal((await home()).shared[0].notes, 'secret note')
  await as(A); await q('select share_activity($1, false, true, true)', [a]); await as(B); assert.equal((await home()).shared.length, 0)
})
await test('photos open only for their owner until shared', async () => {
  await as(A); const path = `${A}/activity/x.jpg`; const r = await log({ activity_type: 'other', activity_date: '2026-04-02T10:00:00Z', photo_url: path }); const see = () => one('select private.can_view_file($1)', [path])
  assert.equal(await see(), true); await as(B); assert.equal(await see(), false)
  await as(A); await q('select share_activity($1, true, false, false)', [r.id]); await as(B); assert.equal(await see(), false)
  await as(A); await q('select share_activity($1, true, false, true)', [r.id]); await as(B); assert.equal(await see(), true)
  await refuses('select save_activity($1)', [{ id: id(), is_new: true, activity_type: 'other', activity_date: '2026-04-01T10:00:00Z', photo_url: path }], /photo/)
})

console.log('A little love')
await test('a boost arrives once and notifies', async () => {
  await as(A); const m = id(); for (let i = 0; i < 2; i++) await q('select send_love($1)', [{ id: m, message_type: 'boost', content: 'PROUD OF YOU!' }])
  await as(B); assert.equal(+await one('select count(*) from messages where id = $1', [m]), 1); assert.equal(+await one(`select count(*) from notifications where body = 'PROUD OF YOU!'`), 1)
  await as(A); await q('select open_message($1)', [m]); await as(B); assert.equal(await one('select read_at from messages where id = $1', [m]), null); await q('select open_message($1)', [m]); assert.ok(await one('select read_at from messages where id = $1', [m]))
})
await test('nudges stop at three a day, and can be switched off', async () => {
  await as(B); await q(`update profiles set notification_preferences = notification_preferences || '{"nudges": false}'`); await as(A)
  for (let i = 0; i < 3; i++) await q('select send_love($1)', [{ id: id(), message_type: 'nudge', content: 'hi' }]); await refuses('select send_love($1)', [{ id: id(), message_type: 'nudge', content: 'hi' }], /plenty/)
  await as(B); assert.equal(+await one(`select count(*) from notifications where body = 'hi'`), 0)
})
await test('reminders fire once, at local time, and skip active days', async () => {
  await as(B); await q(`update reminders set enabled = true, scheduled_time = '17:30' where reminder_type = 'daily_checkin'`)
  const n = async () => { await admin(); await q('select private.send_reminders()'); return +await one(`select count(*) from notifications where user_id = $1 and kind = 'reminder' and title like '%time for you%'`, [B]) }
  await clock('2026-04-08T00:00:00Z'); assert.equal(await n(), 0); await clock('2026-04-08T00:35:00Z'); assert.equal(await n(), 1); assert.equal(await n(), 1)
  await clock('2026-04-08T23:00:00Z'); await as(B); await log({ activity_date: '2026-04-08T22:00:00Z' }); await clock('2026-04-09T00:35:00Z'); assert.equal(await n(), 1)
})

console.log('Challenges')
await test('a shared total, opt-in, without saying who did what', async () => {
  await as(A); await q('select start_challenge($1)', [{ title: 'Sixty together', challenge_type: 'minutes', mode: 'together', target: 60 }])
  await as(B); let c = (await home()).challenges[0]; assert.equal(c.mine.response, 'invited'); const before = +c.percentage
  await q(`select answer_challenge($1, 'joined')`, [c.id]); c = (await home()).challenges[0]; assert.equal(+c.percentage, before + 50); assert.ok(!('friend_progress' in c))
  await as(A); const r = await log({ activity_date: '2026-04-08T23:00:00Z', duration_minutes: 40 }); assert.ok(kinds(r).includes('challenge:100')); assert.ok((await home()).challenges[0].completed_at)
  await q('select delete_activity($1)', [r.id]); assert.equal((await home()).challenges[0].completed_at, null)
})
await test('a challenge that follows each friend’s own goals', async () => {
  await clock('2026-04-13T15:00:00Z')
  const settle = async () => { await admin(); await q('set constraints all immediate'); await q('set constraints all deferred') }
  await as(A); await setGoals(goal({ goal_type: 'gym_sessions', unit: 'sessions', target_value: 4 }), goal({ goal_type: 'cardio_minutes', target_value: 90, ring_position: 2 }))
  await as(B); await setGoals(goal({ goal_type: 'gym_sessions', unit: 'sessions', target_value: 2 }), goal({ goal_type: 'custom', unit: 'times', target_value: 1, ring_position: 2 }))
  assert.deepEqual(await one('select challenge_matches()'), ['all_goals', 'gym_sessions'])
  const start = p => q('select start_challenge($1)', [{ title: 'Gym', mode: 'goals', challenge_type: 'gym_sessions', ...p }])
  await refuses('select start_challenge($1)', [{ title: 'x', mode: 'goals', challenge_type: 'cardio_minutes' }], /both need/)
  await refuses('select start_challenge($1)', [{ title: 'x', mode: 'goals', challenge_type: 'minutes' }], /both need/)
  await refuses('select start_challenge($1)', [{ title: 'x', mode: 'each', challenge_type: 'active_days', target: 8 }], /more days/)
  await refuses('select start_challenge($1)', [{ title: 'x', mode: 'each', challenge_type: 'steps', target: 5, weeks: 5 }], /one to four/)
  await refuses('select start_challenge($1)', [{ title: 'x', mode: 'each', challenge_type: 'all_goals', target: 5 }])
  await start({}); const get = async () => (await home()).challenges.find(c => c.title === 'Gym')
  await as(A); await q(`select answer_challenge($1, 'joined')`, [(await get()).id])
  const gym = day => log({ activity_date: day, at_gym: true })
  await gym('2026-04-13T12:00:00Z'); let c = await get(); assert.equal(+c.percentage, 12); assert.equal(+c.mine.progress, 25)
  await as(B); await gym('2026-04-13T13:00:00Z'); await gym('2026-04-13T14:00:00Z'); c = await get(); assert.equal(+c.percentage, 62); assert.ok(!JSON.stringify(c).includes('friend_progress'))
  await as(A); const h = await home(); await setGoals(...h.me.goals.map(g => g.goal_type === 'gym_sessions' ? { ...g, target_value: 1 } : g)); await settle(); await as(A)
  c = await get(); assert.equal(+c.percentage, 100, 'an easier goal moves the challenge'); assert.ok(c.completed_at)
})
await test('dates and longer challenges', async () => {
  await clock('2026-04-13T15:00:00Z'); await as(A)
  await q('select start_challenge($1)', [{ title: 'Later', mode: 'goals', challenge_type: 'all_goals', start: 'next', weeks: 2 }])
  await q('select start_challenge($1)', [{ title: 'Steps', mode: 'together', challenge_type: 'steps', target: 20000 }]); await q('select save_daily_steps($1, 5000)', ['2026-04-13'])
  let cs = (await home()).challenges; const later = cs.find(c => c.title === 'Later'); assert.deepEqual([later.start_date, later.end_date, +later.percentage], ['2026-04-19', '2026-05-02', 0]); assert.equal(+cs.find(c => c.title === 'Steps').percentage, 25)
  await clock('2026-04-20T15:00:00Z'); await as(A); await home(); await log({ activity_date: '2026-04-20T12:00:00Z', at_gym: true, activity_type: 'cardio', duration_minutes: 90 })
  cs = (await home()).challenges; assert.equal(+cs.find(c => c.title === 'Later').percentage, 50, 'one of two weeks done')
  await clock('2026-04-09T00:35:00Z')
})

console.log('Apple Health door')
const key = await (async () => { await as(A); return one('select new_health_key()') })()
const send = async p => { await as(null); return one('select import_with_key($1, $2)', [key, p]) }
const payload = { daily: [{ date: '2026-04-08', steps: 9100, distance_m: 5000 }], workouts: [{ id: 'hk-1', type: 'HKWorkoutActivityTypeRunning', start: '2026-04-08T12:00:00Z', end: '2026-04-08T12:30:00Z' }, { type: 'bad', start: 'not a date' }] }
await test('imports, then recognises the same data', async () => {
  const r = await send(payload); assert.equal(r.added, 2); assert.equal(r.skipped, 1); await admin(); const n = await one('select count(*) from celebrations')
  const s = await send(payload); assert.equal(s.added, 0); assert.equal(s.unchanged, 2); await admin(); assert.equal(await one('select count(*) from celebrations'), n)
  await as(A); assert.equal((await q(`select activity_type, duration_minutes::int m, distance_m from activity_logs where external_activity_id = 'hk-1'`))[0].activity_type, 'running')
  assert.equal(await one(`select distance_m from activity_logs where external_activity_id = 'day:2026-04-08'`), null, 'distance was not allowed')
})
await test('a workout already logged by hand is set aside, not counted twice', async () => {
  await as(A); const m = await log({ activity_type: 'cycling', activity_date: '2026-04-07T12:00:00Z', duration_minutes: 40 }); const min = () => one(`select private.metric($1, 'workout_minutes', null, '2026-04-07', '2026-04-07')`, [A])
  const r = await send({ workouts: [{ id: 'hk-2', type: 'cycling', start: '2026-04-07T12:03:00Z', duration_minutes: 38 }] }); assert.equal(r.duplicates, 1); await admin(); assert.equal(+await min(), 40)
  await as(A); await q('select delete_activity($1)', [m.id]); await admin(); assert.equal(+await min(), 38)
})
await test('health records cannot be shared, and deleted ones stay gone', async () => {
  await as(A); const h = await one(`select id from activity_logs where external_activity_id = 'hk-1'`); await refuses('select share_activity($1, true, false, false)', [h], /private/)
  await q('select delete_activity($1)', [h]); assert.equal((await send(payload)).added, 0)
})
await test('switched off means off, and a wrong key does nothing', async () => {
  await as(null); assert.equal((await one(`select import_with_key('nope', '{}')`)).error, 'bad_key'); await as(A); await q('update health_connections set allow_steps = false')
  assert.equal((await send({ daily: [{ date: '2026-04-06', steps: 5 }] })).skipped, 1); await as(A); await q('select disconnect_health(true)'); assert.equal((await send(payload)).error, 'bad_key')
  await as(A); assert.equal(+await one(`select count(*) from activity_logs where source = 'apple_health'`), 0)
})
await test('monthly recap adds up', async () => {
  await as(A); const r = await one(`select month_recap('2026-03-15')`); assert.equal(+r.mine.total_workout_minutes, +await one(`select sum(duration_minutes) from activity_logs where local_date between '2026-03-01' and '2026-03-31' and activity_type <> 'daily_total'`))
  assert.equal(r.shared.minutes_together % 100, 0); assert.ok(r.mine.active_days >= 5)
})

await q('rollback'); await db.end()
console.log(`\n${passed} passed, ${failures.length} failed`)
process.exit(failures.length ? 1 : 0)
