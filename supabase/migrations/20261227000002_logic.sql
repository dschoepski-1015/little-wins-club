-- The Little Wins Club: goal maths, weekly reset, celebrations and everything the app calls.
-- `private` functions are internals. `public` functions are the app's API; each one works only
-- for the signed-in person (auth.uid()).

-- ---------------------------------------------------------------- time

create function private.clock() returns timestamptz language sql stable set search_path = '' as $$ select now() $$;

create function private.today(p_user uuid) returns date language sql stable set search_path = '' as $$
  select (private.clock() at time zone p.timezone)::date from public.profiles p where p.id = p_user
$$;

create function private.week_of(d date) returns date language sql immutable set search_path = '' as $$
  select d - extract(dow from d)::int
$$;

create function private.lock_user(p_user uuid) returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(p_user::text, 1))
$$;

create function private.me() returns uuid language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'Please sign in again.' using errcode = '28000';
  end if;
  return auth.uid();
end $$;

create function private.friend_of(p_user uuid) returns uuid language sql stable set search_path = '' as $$
  select case when user_one_id = p_user then user_two_id else user_one_id end
  from public.friendship where p_user in (user_one_id, user_two_id)
$$;

create function private.check_timezone() returns trigger language plpgsql set search_path = '' as $$
begin
  begin
    perform now() at time zone new.timezone;
  exception when others then
    raise exception 'That time zone is not one we know.';
  end;
  return new;
end $$;
create trigger check_timezone before insert or update of timezone on public.profiles
  for each row execute function private.check_timezone();

-- ---------------------------------------------------------------- measuring

-- Everything a goal can count, over a range of days. Each log is counted once per metric.
create function private.metric(p_user uuid, p_type text, p_key uuid, p_from date, p_to date) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(case p_type
    when 'steps' then (
      -- A day's own step total already includes the steps from walks, so take the larger, never both.
      select sum(greatest(d.total, d.from_activities)) from (
        select coalesce(max(steps) filter (where activity_type = 'daily_total'), 0) as total,
               coalesce(sum(steps) filter (where activity_type <> 'daily_total'), 0) as from_activities
        from public.activity_logs
        where user_id = p_user and counts and local_date between p_from and p_to group by local_date) d)
    when 'custom' then (
      select sum(amount) from public.custom_goal_entries
      where user_id = p_user and goal_key = p_key and local_date between p_from and p_to)
    else (
      select case p_type
        when 'workout_minutes' then sum(duration_minutes)
        when 'gym_sessions' then sum(session_count) filter (where at_gym)
        when 'strength_sessions' then sum(session_count) filter (where activity_type = 'strength')
        when 'cardio_minutes' then sum(duration_minutes) filter (where activity_type in ('running', 'cycling', 'cardio', 'hiking'))
        when 'walking_sessions' then sum(session_count) filter (where activity_type = 'walking')
        when 'walking_days' then count(distinct local_date) filter (where activity_type = 'walking')
        when 'active_days' then count(distinct local_date)
        when 'sessions' then sum(session_count)
      end
      from public.activity_logs
      where user_id = p_user and counts and activity_type <> 'daily_total' and local_date between p_from and p_to)
  end, 0)
$$;

create function private.average_steps(p_user uuid, p_from date, p_to date) returns numeric
language sql stable set search_path = '' as $$
  select round(avg(s)) from (
    select greatest(coalesce(max(steps) filter (where activity_type = 'daily_total'), 0),
                    coalesce(sum(steps) filter (where activity_type <> 'daily_total'), 0)) as s
    from public.activity_logs where user_id = p_user and counts and steps is not null and local_date between p_from and p_to
    group by local_date) d where s > 0
$$;

create function private.goal_config(g public.weekly_goals) returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('goal_name', g.goal_name, 'goal_type', g.goal_type, 'category', g.category,
    'target_value', g.target_value, 'unit', g.unit, 'frequency', g.frequency, 'days_target', g.days_target,
    'ring_position', g.ring_position, 'ring_color', g.ring_color, 'description', g.description,
    'active', g.active, 'removed', g.removed_at is not null)
$$;

-- The daily target in force on a given day, so a midweek change never re-judges earlier days.
create function private.target_on(p_goal public.weekly_goals, p_day date) returns numeric
language sql stable set search_path = '' as $$
  select coalesce((
    select (v.config->>'target_value')::numeric from public.goal_versions v
    where v.goal_id = p_goal.id and v.effective_date <= p_day
      and v.config->>'frequency' = 'daily'
    order by v.version desc limit 1), p_goal.target_value)
$$;

create function private.refresh_week(p_user uuid, p_week date) returns void
language plpgsql set search_path = '' as $$
declare
  g public.weekly_goals;
  v_today date := private.today(p_user);
  v_value numeric; v_pct numeric; v_day numeric; v_day_pct numeric; v_target numeric;
begin
  for g in select * from public.weekly_goals where user_id = p_user and week_start = p_week loop
    -- A removed or paused goal keeps the progress it had, so it is not measured again.
    if (g.removed_at is not null or not g.active) and exists (select 1 from public.goal_progress where goal_id = g.id) then
      update public.goal_progress set active = false, ring_position = null where goal_id = g.id and active;
      continue;
    end if;
    v_day := null; v_day_pct := null;
    if g.frequency = 'weekly' then
      v_value := private.metric(p_user, g.goal_type, g.goal_key, p_week, p_week + 6);
      v_pct := v_value / g.target_value * 100;
    else
      select count(*) into v_value from generate_series(0, 6) i
        where private.metric(p_user, g.goal_type, g.goal_key, p_week + i, p_week + i) >= private.target_on(g, p_week + i);
      v_pct := v_value / g.days_target * 100;
      if v_today between p_week and p_week + 6 then
        v_day := private.metric(p_user, g.goal_type, g.goal_key, v_today, v_today);
        v_target := private.target_on(g, v_today);
        v_day_pct := floor(v_day / v_target * 100);
      end if;
    end if;
    -- Always round down: 99.6% is not finished yet.
    v_pct := floor(v_pct);
    insert into public.goal_progress as p (user_id, goal_id, week_start, week_end, goal_name, category, goal_type,
        target_value, unit, frequency, days_target, ring_position, ring_color, active,
        current_value, completion_percentage, today_value, today_percentage)
      values (p_user, g.id, p_week, p_week + 6, g.goal_name, g.category, g.goal_type,
        g.target_value, g.unit, g.frequency, g.days_target, g.ring_position, g.ring_color, g.active and g.removed_at is null,
        v_value, v_pct, v_day, v_day_pct)
      on conflict (goal_id) do update set goal_name = excluded.goal_name, category = excluded.category,
        goal_type = excluded.goal_type, target_value = excluded.target_value, unit = excluded.unit,
        frequency = excluded.frequency, days_target = excluded.days_target, ring_position = excluded.ring_position,
        ring_color = excluded.ring_color, active = excluded.active,
        today_value = excluded.today_value, today_percentage = excluded.today_percentage,
        recalculated_at = case when p.finalized_at is not null and p.current_value <> excluded.current_value
          then private.clock() else p.recalculated_at end,
        current_value = excluded.current_value, completion_percentage = excluded.completion_percentage;
  end loop;

  insert into public.weekly_summaries as s (user_id, week_start, completed_goals, total_goals, completion_percentage,
      workout_minutes, activity_sessions, active_days, average_steps)
    select p_user, p_week,
      count(*) filter (where completion_percentage >= 100), count(*),
      coalesce(floor(avg(least(completion_percentage, 100))), 0),
      private.metric(p_user, 'workout_minutes', null, p_week, p_week + 6),
      private.metric(p_user, 'sessions', null, p_week, p_week + 6),
      private.metric(p_user, 'active_days', null, p_week, p_week + 6),
      private.average_steps(p_user, p_week, p_week + 6)
    from public.goal_progress where user_id = p_user and week_start = p_week and active
    on conflict (user_id, week_start) do update set completed_goals = excluded.completed_goals,
      total_goals = excluded.total_goals, completion_percentage = excluded.completion_percentage,
      workout_minutes = excluded.workout_minutes, activity_sessions = excluded.activity_sessions,
      active_days = excluded.active_days, average_steps = excluded.average_steps;
end $$;

create function private.refresh_month(p_user uuid, p_month date) returns void
language sql set search_path = '' as $$
  insert into public.monthly_summaries (user_id, month, total_workout_minutes, total_sessions, average_steps,
      active_days, goal_completion_percentage, top_activity, updated_at)
  select p_user, p_month,
    private.metric(p_user, 'workout_minutes', null, p_month, m.last_day),
    private.metric(p_user, 'sessions', null, p_month, m.last_day),
    private.average_steps(p_user, p_month, m.last_day),
    private.metric(p_user, 'active_days', null, p_month, m.last_day),
    -- a week belongs to the month it ends in
    (select floor(avg(completion_percentage)) from public.weekly_summaries
      where user_id = p_user and total_goals > 0 and week_start + 6 between p_month and m.last_day),
    (select activity_type from public.activity_logs where user_id = p_user and counts and activity_type <> 'daily_total'
      and local_date between p_month and m.last_day
      group by activity_type order by count(distinct local_date) desc, count(*) desc, activity_type limit 1),
    private.clock()
  from (select (p_month + interval '1 month' - interval '1 day')::date as last_day) m
  on conflict (user_id, month) do update set total_workout_minutes = excluded.total_workout_minutes,
    total_sessions = excluded.total_sessions, average_steps = excluded.average_steps, active_days = excluded.active_days,
    goal_completion_percentage = excluded.goal_completion_percentage, top_activity = excluded.top_activity,
    updated_at = excluded.updated_at
$$;

-- ---------------------------------------------------------------- the weekly reset

-- Safe to run any number of times: archives every finished week and opens the current one.
create function private.roll_weeks(p_user uuid) returns date
language plpgsql set search_path = '' as $$
declare v_now date; w date;
begin
  perform private.lock_user(p_user);
  v_now := private.week_of(private.today(p_user));
  select max(week_start) into w from public.weekly_goals where user_id = p_user;
  while w < v_now loop
    perform private.refresh_week(p_user, w);
    update public.goal_progress set finalized_at = private.clock(), today_value = null, today_percentage = null
      where user_id = p_user and week_start = w and finalized_at is null;
    update public.weekly_summaries set finalized_at = private.clock()
      where user_id = p_user and week_start = w and finalized_at is null;
    insert into public.weekly_goals (user_id, goal_key, week_start, goal_name, goal_type, category, target_value, unit,
        frequency, days_target, ring_position, ring_color, description, sort, active)
      select user_id, goal_key, w + 7, goal_name, goal_type, category, target_value, unit,
        frequency, days_target, ring_position, ring_color, description, sort, active
      from public.weekly_goals where user_id = p_user and week_start = w and removed_at is null
      on conflict (user_id, week_start, goal_key) do nothing;
    insert into public.goal_versions (goal_id, version, user_id, config, effective_date)
      select g.id, 1, p_user, private.goal_config(g), w + 7 from public.weekly_goals g
      where g.user_id = p_user and g.week_start = w + 7
      on conflict do nothing;
    exit when not exists (select 1 from public.weekly_goals where user_id = p_user and week_start = w + 7);
    w := w + 7;
  end loop;
  perform private.refresh_week(p_user, v_now);
  return v_now;
end $$;

-- ---------------------------------------------------------------- notifications

create function private.in_quiet_hours(p_user uuid) returns boolean language sql stable set search_path = '' as $$
  select case when q.s <= q.e then q.t >= q.s and q.t < q.e else q.t >= q.s or q.t < q.e end
  from (select (private.clock() at time zone timezone)::time as t,
          coalesce(notification_preferences->>'quiet_start', '21:30')::time as s,
          coalesce(notification_preferences->>'quiet_end', '07:30')::time as e
        from public.profiles where id = p_user) q
$$;

create function private.notify(p_user uuid, p_pref text, p_kind text, p_title text, p_body text, p_url text,
  p_push boolean default true, p_ignore_quiet boolean default false) returns void
language plpgsql set search_path = '' as $$
declare v_prefs jsonb; v_push boolean; v_url text; v_secret text;
begin
  select notification_preferences into v_prefs from public.profiles where id = p_user;
  if v_prefs is null or (p_pref is not null and not coalesce((v_prefs->>p_pref)::boolean, true)) then return; end if;
  v_push := p_push and coalesce((v_prefs->>'push')::boolean, true)
    and (p_ignore_quiet or not private.in_quiet_hours(p_user))
    and exists (select 1 from public.push_subscriptions where user_id = p_user);
  insert into public.notifications (user_id, kind, title, body, url, push_state)
    values (p_user, p_kind, p_title, p_body, p_url, case when v_push then 'pending' else 'none' end);
  if v_push then
    select value into v_url from private.config where key = 'functions_url';
    select value into v_secret from private.config where key = 'push_secret';
    if v_url is not null then
      perform net.http_post(url := v_url || '/push', body := '{}'::jsonb,
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret));
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- celebrations

create function private.celebrate(p_user uuid, p_kind text, p_key text, p_milestone int default null, p_label text default null,
  p_color text default null, p_activity uuid default null, p_goal uuid default null, p_week date default null, p_day date default null)
returns void language sql set search_path = '' as $$
  insert into public.celebrations (user_id, kind, dedupe_key, milestone, label, ring_color, activity_id, goal_key, week_start, on_date, created_at)
  values (p_user, p_kind, p_user || ':' || p_key, p_milestone, p_label, p_color, p_activity, p_goal, p_week, p_day, clock_timestamp())
  on conflict (dedupe_key) do nothing
$$;

create function private.step_reached(p_pct numeric) returns int language sql immutable set search_path = '' as $$
  select case when p_pct >= 100 then 100 when p_pct >= 75 then 75 when p_pct >= 50 then 50 when p_pct >= 25 then 25 else 0 end
$$;

-- One goal, one period: celebrate the highest step reached, and quietly take back any
-- celebration that a corrected entry no longer supports.
create function private.celebrate_goal(p_user uuid, p_goal public.goal_progress, p_key uuid, p_pct numeric, p_week date, p_day date)
returns void language plpgsql set search_path = '' as $$
declare v_step int := private.step_reached(p_pct);
begin
  delete from public.celebrations where user_id = p_user and goal_key = p_key and week_start = p_week
    and on_date is not distinct from p_day and milestone > v_step;
  if v_step = 0 or (v_step < 100 and p_goal.ring_position is null) then return; end if;
  if exists (select 1 from public.celebrations where user_id = p_user and goal_key = p_key and week_start = p_week
    and on_date is not distinct from p_day and milestone >= v_step) then return; end if;
  perform private.celebrate(p_user,
    case when v_step < 100 then 'ring_progress' when p_day is not null then 'ring_closed' else 'goal_completed' end,
    'goal:' || p_key || ':' || coalesce(p_day, p_week) || ':' || case when p_day is null then 'week' else 'day' end || ':' || v_step,
    v_step, null, p_goal.ring_color, null, p_key, p_week, p_day);
end $$;

-- A record is a period that beats every period before it. Later bests do not take an earlier record away.
create function private.check_record(p_user uuid, p_type text, p_key text, p_value numeric, p_before numeric, p_others numeric,
  p_activity uuid, p_recent boolean) returns void language plpgsql set search_path = '' as $$
begin
  if p_value is null or p_before is null or p_before <= 0 or p_value <= p_before then
    delete from public.celebrations where dedupe_key = p_user || ':record:' || p_type || ':' || p_key;
  elsif p_recent and p_value > coalesce(p_others, 0) then
    perform private.celebrate(p_user, 'record', 'record:' || p_type || ':' || p_key, null, null, null, p_activity);
  end if;
end $$;

create function private.streaks(p_user uuid) returns jsonb language sql stable set search_path = '' as $$
  with days as (
    select distinct local_date d from public.activity_logs
    where user_id = p_user and counts and activity_type <> 'daily_total' and local_date <= private.today(p_user)),
  day_runs as (select min(d) a, max(d) b, count(*)::int n from (select d, d - (row_number() over (order by d))::int g from days) x group by g),
  weeks as (select distinct private.week_of(d) w from days),
  week_runs as (select min(w) a, max(w) b, count(*)::int n from (select w, w - 7 * (row_number() over (order by w))::int g from weeks) x group by g),
  goal_weeks as (select week_start w from public.weekly_summaries where user_id = p_user and completed_goals > 0),
  goal_runs as (select max(w) b, count(*)::int n from (select w, w - 7 * (row_number() over (order by w))::int g from goal_weeks) x group by g),
  t as (select private.today(p_user) d, private.week_of(private.today(p_user)) w)
  select jsonb_build_object(
    'days', coalesce((select n from day_runs, t where b >= t.d - 1 order by b desc limit 1), 0),
    'best_days', coalesce((select max(n) from day_runs), 0),
    'last_days', coalesce((select n from day_runs order by b desc limit 1), 0),
    'weeks', coalesce((select n from week_runs, t where b >= t.w - 7 order by b desc limit 1), 0),
    'weeks_since', (select a from week_runs, t where b >= t.w - 7 order by b desc limit 1),
    'goal_weeks', coalesce((select n from goal_runs, t where b >= t.w - 7 order by b desc limit 1), 0),
    'best_goal_weeks', coalesce((select max(n) from goal_runs), 0))
$$;

create function private.refresh_challenges(p_user uuid) returns void language plpgsql set search_path = '' as $$
declare c public.challenges; v_friend uuid := private.friend_of(p_user); v numeric; v_pct numeric; v_who uuid;
begin
  for c in select ch.* from public.challenges ch join public.challenge_progress cp on cp.challenge_id = ch.id
    where cp.user_id = p_user and cp.response = 'joined' and ch.active and private.today(p_user) between ch.start_date and ch.end_date + 7
  loop
    v := case c.challenge_type
      when 'active_days' then private.metric(p_user, 'active_days', null, c.start_date, c.end_date)
      when 'workouts' then private.metric(p_user, 'sessions', null, c.start_date, c.end_date)
      when 'minutes' then private.metric(p_user, 'workout_minutes', null, c.start_date, c.end_date)
      when 'walks' then private.metric(p_user, 'walking_sessions', null, c.start_date, c.end_date)
      when 'new_movement' then (select count(distinct a.activity_type) from public.activity_logs a
        where a.user_id = p_user and a.counts and a.activity_type not in ('daily_total', 'other')
          and a.local_date between c.start_date and c.end_date
          and not exists (select 1 from public.activity_logs b where b.user_id = p_user and b.counts
            and b.activity_type = a.activity_type and b.local_date < c.start_date))
    end;
    update public.challenge_progress set progress = v where challenge_id = c.id and user_id = p_user;
    v_pct := private.challenge_percent(c.id);
    if v_pct < 100 then
      update public.challenges set completed_at = null where id = c.id and completed_at is not null;
      delete from public.celebrations where dedupe_key like '%:challenge:' || c.id || ':100';
    elsif c.completed_at is null then
      update public.challenges set completed_at = private.clock() where id = c.id;
    end if;
    if v_pct >= 50 and not exists (select 1 from public.celebrations
      where dedupe_key like '%:challenge:' || c.id || ':%' and milestone >= case when v_pct >= 100 then 100 else 50 end) then
      perform private.celebrate(p_user, 'challenge', 'challenge:' || c.id || ':' || case when v_pct >= 100 then 100 else 50 end,
        case when v_pct >= 100 then 100 else 50 end, c.title);
    end if;
  end loop;
end $$;

-- Shared percentage only. Never says who brought what.
create function private.challenge_percent(p_challenge uuid) returns numeric language sql stable set search_path = '' as $$
  select coalesce(floor(case c.mode when 'together' then least(sum(p.progress) / c.target, 1) * 100
    else avg(least(p.progress / c.target, 1)) * 100 end), 0)
  from public.challenges c join public.challenge_progress p on p.challenge_id = c.id and p.response = 'joined'
  where c.id = p_challenge group by c.id
$$;

-- Runs after anything that changes activity. Returns the celebrations it created.
create function private.after_change(p_user uuid, p_dates date[], p_activities uuid[] default '{}', p_log_events boolean default true)
returns jsonb language plpgsql set search_path = '' as $$
declare
  d date; w date; v_today date := private.today(p_user); v_week date := private.week_of(private.today(p_user));
  v_from timestamptz := clock_timestamp(); v_friend uuid := private.friend_of(p_user); v_name text;
  a public.activity_logs; gp public.goal_progress; v_key uuid; n int; s jsonb; v_new jsonb; top record; v_recent boolean;
begin
  perform private.roll_weeks(p_user);
  for w in select distinct private.week_of(x) from unnest(p_dates) x loop perform private.refresh_week(p_user, w); end loop;
  for d in select distinct date_trunc('month', x)::date from unnest(p_dates) x
    union select distinct date_trunc('month', private.week_of(x) + 6)::date from unnest(p_dates) x loop
    perform private.refresh_month(p_user, d);
  end loop;

  -- 1. something was logged (the newest one only, so an import is one event, not thirty)
  if p_log_events then
    select * into a from public.activity_logs where id = any(p_activities) and counts and activity_type <> 'daily_total'
      and local_date >= least(v_week, v_today - 2) order by activity_date desc limit 1;
    if a.id is not null then perform private.celebrate(p_user, 'activity', 'log:' || a.id, p_activity => a.id); end if;
  end if;

  -- 2. rings and goals, this week only
  for gp in select * from public.goal_progress where user_id = p_user and week_start = v_week and active loop
    select goal_key into v_key from public.weekly_goals where id = gp.goal_id;
    if gp.frequency = 'daily' then
      perform private.celebrate_goal(p_user, gp, v_key, gp.today_percentage, v_week, v_today);
      if gp.completion_percentage >= 100 then
        perform private.celebrate(p_user, 'goal_completed', 'goal:' || v_key || ':' || v_week || ':week:100', 100, null, gp.ring_color, null, v_key, v_week);
      else
        delete from public.celebrations where dedupe_key = p_user || ':goal:' || v_key || ':' || v_week || ':week:100';
      end if;
    else
      perform private.celebrate_goal(p_user, gp, v_key, gp.completion_percentage, v_week, null);
    end if;
  end loop;
  select count(*) into n from public.goal_progress where user_id = p_user and week_start = v_week and active;
  if n >= 2 and not exists (select 1 from public.goal_progress where user_id = p_user and week_start = v_week and active and completion_percentage < 100) then
    perform private.celebrate(p_user, 'all_goals', 'all:' || v_week);
  else
    delete from public.celebrations where dedupe_key = p_user || ':all:' || v_week;
  end if;

  -- 3. personal records
  for a in select * from public.activity_logs where id = any(p_activities) and activity_type <> 'daily_total' loop
    v_recent := a.local_date >= least(v_week, v_today - 2);
    perform private.check_record(p_user, 'longest_activity', a.id::text, case when a.counts then a.duration_minutes end,
      (select max(duration_minutes) from public.activity_logs where user_id = p_user and counts and id <> a.id and activity_date <= a.activity_date),
      (select max(duration_minutes) from public.activity_logs where user_id = p_user and counts and id <> a.id), a.id, v_recent);
  end loop;
  for d in select distinct x from unnest(p_dates) x loop
    perform private.check_record(p_user, 'steps_day', d::text, private.metric(p_user, 'steps', null, d, d), b.earlier, b.others, null,
      d >= least(v_week, v_today - 2))
    from (select max(v) filter (where x.on_day < d) as earlier , max(v) as others from (
      select local_date as on_day, private.metric(p_user, 'steps', null, local_date, local_date) v from public.activity_logs
      where user_id = p_user and counts and steps > 0 and local_date <> d group by local_date) x) b;
  end loop;
  for w in select distinct private.week_of(x) from unnest(p_dates) x loop
    perform private.check_record(p_user, 'minutes_week', w::text, private.metric(p_user, 'workout_minutes', null, w, w + 6),
      (select max(workout_minutes) from public.weekly_summaries where user_id = p_user and week_start < w),
      (select max(workout_minutes) from public.weekly_summaries where user_id = p_user and week_start <> w), null, w = v_week);
  end loop;
  delete from public.personal_records where user_id = p_user;
  insert into public.personal_records (user_id, record_type, record_value, achieved_at)
    select * from (select p_user, 'longest_activity', duration_minutes, local_date from public.activity_logs
      where user_id = p_user and counts and duration_minutes > 0 order by duration_minutes desc, activity_date limit 1) x
    union all select * from (select p_user, 'steps_day', private.metric(p_user, 'steps', null, local_date, local_date) v, local_date
      from public.activity_logs where user_id = p_user and counts and steps > 0 group by local_date order by v desc, local_date limit 1) x
    union all select * from (select p_user, 'minutes_week', workout_minutes, week_start from public.weekly_summaries
      where user_id = p_user and workout_minutes > 0 order by workout_minutes desc, week_start limit 1) x
    union all select * from (select p_user, 'active_days_week', active_days, week_start from public.weekly_summaries
      where user_id = p_user and active_days > 0 order by active_days desc, week_start limit 1) x;

  -- 4. milestones: only the highest one reached, once ever
  select count(*) into n from public.activity_logs where user_id = p_user and counts and activity_type <> 'daily_total';
  delete from public.celebrations where user_id = p_user and dedupe_key like p_user || ':workouts:%' and milestone > n;
  select max(x) into n from unnest(array[1, 5, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500]) x where x <= n;
  if n is not null then perform private.celebrate(p_user, 'milestone', 'workouts:' || n, n,
    case n when 1 then 'their very first workout in the club' else n || ' workouts' end); end if;
  if exists (select 1 from public.weekly_summaries where user_id = p_user and completed_goals > 0) then
    perform private.celebrate(p_user, 'milestone', 'first_goal', 1, 'their first completed weekly goal');
  end if;
  s := private.streaks(p_user);
  select max(x) into n from unnest(array[4, 8, 12, 26, 52]) x where x <= (s->>'weeks')::int;
  if n is not null then perform private.celebrate(p_user, 'milestone', 'active_weeks:' || n || ':' || (s->>'weeks_since'), n, n || ' active weeks in a row'); end if;

  -- 5. together
  if v_friend is not null then
    perform private.refresh_challenges(p_user);
    if private.metric(p_user, 'active_days', null, v_week, v_week + 6) > 0 and private.metric(v_friend, 'active_days', null, v_week, v_week + 6) > 0
      and not exists (select 1 from public.celebrations where dedupe_key like '%:together:' || v_week) then
      perform private.celebrate(p_user, 'together', 'together:' || v_week);
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'milestone', c.milestone, 'label', c.label, 'ring_color', c.ring_color)
      order by c.created_at), '[]') into v_new
    from public.celebrations c where c.user_id = p_user and c.created_at >= v_from;

  -- 6. tell the friend once, about the best bit
  if v_friend is not null and jsonb_array_length(v_new) > 0 then
    select display_name into v_name from public.profiles where id = p_user;
    select x->>'kind' as kind, x->>'label' as label into top from jsonb_array_elements(v_new) x
      order by array_position(array['together', 'all_goals', 'goal_completed', 'challenge', 'milestone', 'record', 'ring_closed', 'ring_progress', 'activity'], x->>'kind') limit 1;
    perform private.notify(v_friend, 'celebrations', 'celebration',
      case top.kind
        when 'together' then '💗 Both of you showed up this week!'
        when 'all_goals' then '🎉 ' || v_name || ' finished every goal this week!'
        when 'goal_completed' then '🎉 ' || v_name || ' completed a weekly goal!'
        when 'challenge' then '🌼 Your shared challenge hit a milestone!'
        when 'milestone' then '⭐ ' || v_name || ' reached a milestone!'
        when 'record' then '✨ ' || v_name || ' set a personal record!'
        when 'ring_closed' then '✨ ' || v_name || ' just closed a ring!'
        when 'ring_progress' then '✨ ' || v_name || '''s ring is filling up!'
        else '🌷 ' || v_name || ' just earned a little win!' end,
      case top.kind when 'together' then 'That''s what we''re talking about.' else 'Send a little love?' end,
      '/love',
      -- at most one celebration push every 15 minutes; the rest wait quietly in the app
      not exists (select 1 from public.notifications where user_id = v_friend and kind = 'celebration'
        and push_state <> 'none' and created_at > now() - interval '15 minutes'));
  end if;
  return v_new;
end $$;

-- ---------------------------------------------------------------- goals API

create function public.save_goals(p_goals jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.me(); v_week date; v_today date; x jsonb; g public.weekly_goals; old jsonb; v_id uuid; i int := 0; keep uuid[] := '{}'; f text; t text;
begin
  if jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) > 12 then raise exception 'Up to 12 goals, please.'; end if;
  v_week := private.roll_weeks(me); v_today := private.today(me);
  -- free the ring slots first, so two goals can swap places
  create temp table if not exists goal_before (id uuid, config jsonb) on commit drop;
  truncate goal_before;
  insert into goal_before select w.id, private.goal_config(w) from public.weekly_goals w where w.user_id = me and w.week_start = v_week and w.removed_at is null;
  update public.weekly_goals set ring_position = null where user_id = me and week_start = v_week and removed_at is null;

  for x in select * from jsonb_array_elements(p_goals) loop
    i := i + 1; g := null; t := x->>'goal_type';
    f := case when t in ('active_days', 'walking_days') then 'weekly' else x->>'frequency' end;
    if x->>'id' is not null then
      select * into g from public.weekly_goals where id = (x->>'id')::uuid and user_id = me and week_start = v_week and removed_at is null;
      if g.id is null then raise exception 'That goal belongs to a finished week, so it can''t be changed. Reload to see this week''s goals.'; end if;
    end if;
    -- Counting something different makes it a different goal: the old one is kept as it was, and a new one starts.
    if g.id is not null and (g.goal_type <> t or g.frequency <> f) then g := null; end if;
    if g.id is null then
      insert into public.weekly_goals (user_id, week_start, goal_name, goal_type, category, target_value, unit, frequency, days_target,
          ring_color, description, sort, active)
        values (me, v_week, trim(x->>'goal_name'), t, private.category_of(t), (x->>'target_value')::numeric, trim(x->>'unit'), f,
          coalesce((x->>'days_target')::int, 5), x->>'ring_color', coalesce(x->>'description', ''), i, coalesce((x->>'active')::boolean, true))
        returning id into v_id;
    else
      v_id := g.id;
      update public.weekly_goals set goal_name = trim(x->>'goal_name'), target_value = (x->>'target_value')::numeric, unit = trim(x->>'unit'),
        days_target = coalesce((x->>'days_target')::int, 5), ring_color = x->>'ring_color', description = coalesce(x->>'description', ''),
        sort = i, active = coalesce((x->>'active')::boolean, true), updated_at = private.clock()
        where id = v_id;
    end if;
    update public.weekly_goals set ring_position = case when active then (x->>'ring_position')::int end where id = v_id;
    keep := keep || v_id;
  end loop;
  -- measure what is being removed one last time, then set it aside
  update public.weekly_goals set removed_at = private.clock(), updated_at = private.clock()
    where user_id = me and week_start = v_week and removed_at is null and not (id = any(keep));

  insert into public.goal_versions (goal_id, version, user_id, config, effective_date, is_midweek)
    select w.id, coalesce((select max(version) from public.goal_versions v where v.goal_id = w.id), 0) + 1, me, private.goal_config(w),
      -- a brand new goal covers the whole week it starts in
      case when b.id is null then v_week else v_today end, b.id is not null and v_today > v_week
    from public.weekly_goals w left join pg_temp.goal_before b on b.id = w.id
    where w.user_id = me and w.week_start = v_week and (b.id is not null or w.id = any(keep))
      and b.config is distinct from private.goal_config(w);
  perform private.refresh_week(me, v_week);
end $$;

create function private.category_of(t text) returns text language sql immutable set search_path = '' as $$
  select case when t in ('gym_sessions', 'strength_sessions') then 'Strength' when t = 'cardio_minutes' then 'Cardio'
    when t in ('steps', 'walking_sessions', 'walking_days') then 'Walking' when t = 'custom' then 'Custom' else 'Movement' end
$$;

create function public.add_custom_progress(p_goal_id uuid, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); g public.weekly_goals; v_week date; v_today date;
begin
  v_week := private.roll_weeks(me); v_today := private.today(me);
  select * into g from public.weekly_goals where id = p_goal_id and user_id = me and week_start = v_week and goal_type = 'custom' and active and removed_at is null;
  if g.id is null then raise exception 'That goal isn''t part of this week.'; end if;
  if private.metric(me, 'custom', g.goal_key, v_today, v_today) + p_amount < 0 then raise exception 'There isn''t that much to take back today.'; end if;
  insert into public.custom_goal_entries (user_id, goal_key, local_date, amount) values (me, g.goal_key, v_today, p_amount);
  return private.after_change(me, array[v_today]);
end $$;

-- ---------------------------------------------------------------- activity API

create function private.find_duplicate(p_user uuid, p_type text, p_start timestamptz, p_minutes numeric, p_not uuid) returns uuid
language sql stable set search_path = '' as $$
  select id from public.activity_logs where user_id = p_user and counts and activity_type <> 'daily_total' and id is distinct from p_not
    and (activity_type = p_type or 'other' in (activity_type, p_type) or (activity_type in ('cardio', 'running', 'cycling') and p_type in ('cardio', 'running', 'cycling')))
    and activity_date < p_start + make_interval(mins => coalesce(p_minutes, 0)::int + 30)
    and activity_date + make_interval(mins => coalesce(duration_minutes, 0)::int + 30) > p_start
  order by abs(extract(epoch from activity_date - p_start)) limit 1
$$;

-- p: id, is_new, activity_type, activity_date, duration_minutes, steps, session_count, at_gym, notes, photo_url, confirmed
create function public.save_activity(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); v_id uuid := (p->>'id')::uuid; old public.activity_logs; v_tz text; v_at timestamptz := (p->>'activity_date')::timestamptz;
  v_date date; v_type text := p->>'activity_type'; dup public.activity_logs; v_new jsonb;
begin
  perform private.lock_user(me);
  select * into old from public.activity_logs where id = v_id;
  if old.id is not null and old.user_id <> me then raise exception 'That check-in isn''t yours to change.'; end if;
  if old.id is not null and (p->>'is_new')::boolean then return jsonb_build_object('status', 'saved', 'celebrations', '[]'::jsonb); end if;  -- a retry of the same tap
  if old.id is null and not (p->>'is_new')::boolean then raise exception 'That check-in was deleted.'; end if;
  if old.source <> 'manual' then raise exception 'Apple Health entries are changed in Apple Health. You can remove it here instead.'; end if;
  if v_type is null or v_type = 'daily_total' then raise exception 'Pick a kind of movement.'; end if;
  select coalesce(old.timezone, timezone) into v_tz from public.profiles where id = me;
  if v_at is null or v_at > private.clock() + interval '1 hour' then raise exception 'That time hasn''t happened yet.'; end if;
  if v_at < private.clock() - interval '5 years' then raise exception 'That''s a bit too long ago.'; end if;
  v_date := (v_at at time zone v_tz)::date;
  if not coalesce((p->>'confirmed')::boolean, false) then
    select * into dup from public.activity_logs where id = private.find_duplicate(me, v_type, v_at, (p->>'duration_minutes')::numeric, v_id);
    if dup.id is not null and old.id is null then
      return jsonb_build_object('status', 'possible_duplicate', 'other', jsonb_build_object('activity_type', dup.activity_type,
        'activity_date', dup.activity_date, 'duration_minutes', dup.duration_minutes, 'source', dup.source));
    end if;
  end if;
  if coalesce(p->>'photo_url', '') <> '' and split_part(p->>'photo_url', '/', 1) <> me::text then raise exception 'That photo isn''t yours.'; end if;
  insert into public.activity_logs as a (id, user_id, activity_type, activity_date, timezone, local_date, duration_minutes, steps, session_count, at_gym, notes, photo_url)
    values (v_id, me, v_type, v_at, v_tz, v_date, (p->>'duration_minutes')::numeric, (p->>'steps')::int, coalesce((p->>'session_count')::int, 1),
      coalesce((p->>'at_gym')::boolean, false), trim(coalesce(p->>'notes', '')), nullif(p->>'photo_url', ''))
    on conflict (id) do update set activity_type = excluded.activity_type, activity_date = excluded.activity_date, local_date = excluded.local_date,
      duration_minutes = excluded.duration_minutes, steps = excluded.steps, session_count = excluded.session_count, at_gym = excluded.at_gym,
      notes = excluded.notes, photo_url = excluded.photo_url,
      share_photo = a.share_photo and a.photo_url is not distinct from excluded.photo_url,  -- a new photo needs a new yes
      share_notes = a.share_notes and a.notes = excluded.notes,
      updated_at = private.clock();
  v_new := private.after_change(me, array_remove(array[v_date, old.local_date], null), array[v_id], old.id is null);
  return jsonb_build_object('status', 'saved', 'celebrations', v_new);
end $$;

create function public.delete_activity(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); a public.activity_logs; v_restored uuid; v_date date;
begin
  perform private.lock_user(me);
  -- if a look-alike had been set aside because of this one, it counts again
  select id into v_restored from public.activity_logs where user_id = me and not counts and duplicate_of = p_id limit 1;
  delete from public.activity_logs where id = p_id and user_id = me returning * into a;
  if a.id is null then return null; end if;
  if a.source <> 'manual' and a.external_activity_id is not null then
    insert into private.deleted_imports values (me, a.source, a.external_activity_id) on conflict do nothing;
  end if;
  update public.activity_logs set counts = true where id = v_restored returning local_date into v_date;
  perform private.after_change(me, array_remove(array[a.local_date, v_date], null), '{}', false);
  return a.photo_url;
end $$;

create function public.count_activity(p_id uuid, p_counts boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); d date;
begin
  perform private.lock_user(me);
  update public.activity_logs set counts = p_counts, duplicate_of = case when p_counts then null else duplicate_of end
    where id = p_id and user_id = me returning local_date into d;
  if d is not null then perform private.after_change(me, array[d], array[p_id], false); end if;
end $$;

create function public.save_daily_steps(p_date date, p_steps int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); v_tz text;
begin
  perform private.lock_user(me);
  select timezone into v_tz from public.profiles where id = me;
  if p_date is null or p_date > private.today(me) or p_date < private.today(me) - 366 then raise exception 'Pick a day up to today.'; end if;
  insert into public.activity_logs (user_id, activity_type, activity_date, timezone, local_date, steps, session_count)
    values (me, 'daily_total', p_date::timestamp at time zone v_tz, v_tz, p_date, p_steps, 0)
    on conflict (user_id, source, local_date) where activity_type = 'daily_total' do update set steps = excluded.steps, updated_at = private.clock();
  return private.after_change(me, array[p_date]);
end $$;

create function public.share_activity(p_id uuid, p_share boolean, p_notes boolean, p_photo boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); a public.activity_logs;
begin
  select * into a from public.activity_logs where id = p_id and user_id = me;
  if a.id is null then raise exception 'That check-in isn''t yours to share.'; end if;
  if a.source <> 'manual' and p_share then raise exception 'Apple Health records always stay private.'; end if;
  update public.activity_logs set shared_with_friend = p_share, share_notes = p_share and p_notes and notes <> '',
    share_photo = p_share and p_photo and photo_url is not null where id = p_id;
end $$;

-- ---------------------------------------------------------------- home

create function private.rings_for_friend(p_user uuid, p_week date) returns jsonb language sql stable set search_path = '' as $$
  -- Percentages only: no totals, no targets.
  select coalesce(jsonb_agg(jsonb_build_object('goal_name', goal_name, 'ring_position', ring_position, 'ring_color', ring_color,
    'frequency', frequency, 'percentage', coalesce(today_percentage, completion_percentage), 'week_percentage', completion_percentage)
    order by ring_position nulls last, goal_name), '[]')
  from public.goal_progress where user_id = p_user and week_start = p_week and active
$$;

create function public.home() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); friend uuid; w date; fw date; r jsonb;
begin
  friend := private.friend_of(me);
  -- always lock in the same order, so two phones opening at once cannot block each other
  if friend is not null and friend < me then fw := private.roll_weeks(friend); end if;
  w := private.roll_weeks(me);
  if friend is not null and friend > me then fw := private.roll_weeks(friend); end if;

  select jsonb_build_object(
    'me', jsonb_build_object('id', p.id, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'today', private.today(me), 'week_start', w,
      'timezone', p.timezone, 'preferences', p.notification_preferences,
      'overall', coalesce((select completion_percentage from public.weekly_summaries where user_id = me and week_start = w), 0),
      'goals', coalesce((select jsonb_agg(to_jsonb(g) - 'user_id' || jsonb_build_object(
          'current_value', gp.current_value, 'completion_percentage', gp.completion_percentage, 'today_value', gp.today_value, 'today_percentage', gp.today_percentage,
          'adjusted_on', (select max(effective_date) from public.goal_versions v where v.goal_id = g.id and v.is_midweek),
          'original', (select config from public.goal_versions v where v.goal_id = g.id and v.version = 1))
          order by g.ring_position nulls last, g.sort)
        from public.weekly_goals g join public.goal_progress gp on gp.goal_id = g.id
        where g.user_id = me and g.week_start = w and g.removed_at is null), '[]'::jsonb),
      'streaks', private.streaks(me),
      'checked_in', exists (select 1 from public.daily_checkins c where c.user_id = me and c.local_date = private.today(me)))
  ) into r from public.profiles p where p.id = me;

  if friend is not null then
    r := r || (select jsonb_build_object('friend', jsonb_build_object('id', p.id, 'display_name', p.display_name, 'avatar_url', p.avatar_url,
      'today', private.today(friend), 'week_start', fw,
      'overall', coalesce((select completion_percentage from public.weekly_summaries where user_id = friend and week_start = fw), 0),
      'goals', private.rings_for_friend(friend, fw))) from public.profiles p where p.id = friend);
  end if;

  return r || jsonb_build_object(
    'unread_notifications', (select count(*) from public.notifications where user_id = me and read_at is null),
    'moods', coalesce((select jsonb_agg(jsonb_build_object('user_id', c.user_id, 'mood', c.mood, 'note', c.note)) from public.daily_checkins c
      where (c.user_id = me and c.local_date = private.today(me)) or (c.user_id = friend and c.local_date = private.today(friend))), '[]'::jsonb),
    'challenges', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description, 'challenge_type', c.challenge_type,
        'mode', c.mode, 'target', c.target, 'start_date', c.start_date, 'end_date', c.end_date, 'completed_at', c.completed_at, 'created_by', c.created_by,
        'percentage', coalesce(private.challenge_percent(c.id), 0),
        'mine', (select jsonb_build_object('response', response, 'progress', progress) from public.challenge_progress where challenge_id = c.id and user_id = me),
        'friend_response', (select response from public.challenge_progress where challenge_id = c.id and user_id = friend)) order by c.created_at desc)
      from public.challenges c where c.active and private.today(me) <= c.end_date + 1), '[]'::jsonb),
    'shared', coalesce((select jsonb_agg(s) from (
      select id, user_id, activity_type, local_date, activity_date, duration_minutes, steps,
        case when share_notes then notes end as notes, case when share_photo then photo_url end as photo_url, updated_at
      from public.activity_logs where shared_with_friend and user_id in (me, friend) order by activity_date desc limit 10) s), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------- a little love API

create function public.send_love(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); friend uuid := private.friend_of(me); t text := p->>'message_type'; v_name text; v_text text := trim(coalesce(p->>'content', '')); v_rows int;
  v_since timestamptz := private.clock() - interval '24 hours';
begin
  perform private.lock_user(me);
  if friend is null then raise exception 'Your bestie hasn''t joined yet. Invite them from settings first.'; end if;
  if exists (select 1 from public.messages where id = (p->>'id')::uuid) then return; end if;
  if t = 'nudge' and (select count(*) from public.messages where sender_id = me and message_type = 'nudge' and created_at > v_since) >= 3 then
    raise exception 'Three nudges a day is plenty. Try sending a boost instead?';
  end if;
  if (select count(*) from public.messages where sender_id = me and created_at > v_since) >= 100 then
    raise exception 'That''s 100 little loves today! More tomorrow.';
  end if;
  if (p->>'sticker_url') is not null and (p->>'sticker_url') !~ ('^(art:[a-z-]+|' || me || '/love/[A-Za-z0-9._-]+)$') then raise exception 'That sticker didn''t work.'; end if;
  insert into public.messages (id, sender_id, recipient_id, message_type, content, sticker_url, celebration_id, reply_to)
    values ((p->>'id')::uuid, me, friend, t, v_text, p->>'sticker_url',
      (select id from public.celebrations where id = (p->>'celebration_id')::uuid and user_id in (me, friend)),
      (select id from public.messages where id = (p->>'reply_to')::uuid and me in (sender_id, recipient_id)));
  select display_name into v_name from public.profiles where id = me;
  perform private.notify(friend, case when t = 'nudge' then 'nudges' else 'boosts' end, 'message',
    case when t = 'nudge' then '🌼 A gentle nudge from ' || v_name when p->>'reply_to' is not null then '💌 ' || v_name || ' wrote back'
      when t = 'sticker' then '🌷 ' || v_name || ' sent a sticker' when t = 'jar' then '💌 A note from the Boost Jar, sent by ' || v_name
      else '💗 ' || v_name || ' sent you a little love' end,
    coalesce(nullif(v_text, ''), 'Open it to see.'), '/love');
end $$;

create function public.open_message(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.messages set read_at = private.clock() where id = p_id and recipient_id = auth.uid() and read_at is null
$$;

create function public.check_in_today(p_mood text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); v_today date := private.today(auth.uid()); v_had boolean; v_name text; friend uuid := private.friend_of(auth.uid());
begin
  v_had := exists (select 1 from public.daily_checkins where user_id = me and local_date = v_today);
  insert into public.daily_checkins (user_id, local_date, mood, note) values (me, v_today, p_mood, trim(coalesce(p_note, '')))
    on conflict (user_id, local_date) do update set mood = excluded.mood, note = excluded.note;
  if friend is not null and not v_had then
    select display_name into v_name from public.profiles where id = me;
    perform private.notify(friend, 'boosts', 'checkin', '☀️ ' || v_name || ' said hi today', 'See how they''re doing.', '/', false);
  end if;
end $$;

-- ---------------------------------------------------------------- challenges API

create function public.start_challenge(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); friend uuid := private.friend_of(me); v_id uuid; w date := private.week_of(private.today(me)); v_name text;
begin
  perform pg_advisory_xact_lock(hashtextextended('challenges', 2));
  if (select count(*) from public.challenges where active and end_date >= private.today(me)) >= 5 then raise exception 'Five challenges at once is plenty.'; end if;
  insert into public.challenges (created_by, title, description, challenge_type, mode, target, start_date, end_date)
    values (me, trim(p->>'title'), trim(coalesce(p->>'description', '')), p->>'challenge_type', p->>'mode', (p->>'target')::numeric, w, w + 6) returning id into v_id;
  insert into public.challenge_progress (challenge_id, user_id, response) values (v_id, me, 'joined');
  if friend is not null then
    insert into public.challenge_progress (challenge_id, user_id) values (v_id, friend);
    select display_name into v_name from public.profiles where id = me;
    perform private.notify(friend, 'challenges', 'challenge', '🌼 ' || v_name || ' started a challenge', trim(p->>'title') || '. Join in, or skip it, no hard feelings.', '/');
  end if;
  perform private.refresh_challenges(me);
end $$;

create function public.answer_challenge(p_id uuid, p_response text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me();
begin
  insert into public.challenge_progress (challenge_id, user_id, response) values (p_id, me, p_response)
    on conflict (challenge_id, user_id) do update set response = excluded.response, progress = 0;
  perform private.refresh_challenges(me);
end $$;

create function public.end_challenge(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.challenges set active = false where id = p_id and created_by = auth.uid()
$$;

-- ---------------------------------------------------------------- memories API

create function public.month_recap(p_month date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); friend uuid := private.friend_of(me); m date := date_trunc('month', p_month)::date; e date; f timestamptz; t timestamptz; tz text;
begin
  e := (m + interval '1 month' - interval '1 day')::date;
  select timezone into tz from public.profiles where id = me;
  f := m::timestamp at time zone tz; t := (e + 1)::timestamp at time zone tz;
  perform private.roll_weeks(me);
  perform private.refresh_month(me, m);
  perform private.refresh_month(me, (m - interval '1 month')::date);
  return jsonb_build_object(
    'mine', (select to_jsonb(s) from public.monthly_summaries s where user_id = me and month = m),
    'before', (select to_jsonb(s) from public.monthly_summaries s where user_id = me and month = (m - interval '1 month')::date),
    'records', coalesce((select jsonb_agg(record_type) from public.personal_records where user_id = me and achieved_at between m and e), '[]'::jsonb),
    'shared', case when friend is null then null else jsonb_build_object(
      -- rounded down on purpose, so nobody can work out the other person's exact minutes
      'minutes_together', floor((private.metric(me, 'workout_minutes', null, m, e) + private.metric(friend, 'workout_minutes', null, m, e)) / 100) * 100,
      'days_together', (select count(*) from (
        select distinct local_date from public.activity_logs where user_id = me and counts and activity_type <> 'daily_total' and local_date between m and e
        intersect select distinct local_date from public.activity_logs where user_id = friend and counts and activity_type <> 'daily_total' and local_date between m and e) x),
      'challenges', (select count(*) from public.challenges where completed_at >= f and completed_at < t),
      'checkins', (select count(*) from public.daily_checkins where local_date between m and e),
      'loves', (select count(*) from public.messages where created_at >= f and created_at < t),
      'celebrations', (select count(*) from public.celebrations where created_at >= f and created_at < t)) end);
end $$;

-- ---------------------------------------------------------------- setup API

create function private.new_code(n int) returns text language sql volatile set search_path = '' as $$
  -- no look-alike letters
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + get_byte(b, i) % 31, 1), '') from (select extensions.gen_random_bytes(n) b) x, generate_series(0, n - 1) i
$$;
create function private.hash_code(c text) returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(upper(regexp_replace(c, '[^A-Za-z0-9]', '', 'g')), 'sha256'), 'hex')
$$;

create function public.create_invite() returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); c text := private.new_code(20);
begin
  if private.friend_of(me) is not null then raise exception 'Your club of two is already complete.'; end if;
  delete from private.invites where used_at is null;  -- only the newest link works
  insert into private.invites (code_hash, created_by, expires_at) values (private.hash_code(c), me, now() + interval '7 days');
  return c;
end $$;

create function public.new_recovery_code() returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); c text := private.new_code(20);
begin
  insert into private.recovery_codes values (me, private.hash_code(c)) on conflict (user_id) do update set code_hash = excluded.code_hash, created_at = now();
  return c;
end $$;

create function public.invite_status(p_code text) returns jsonb language sql stable security definer set search_path = '' as $$
  -- the code itself is the secret, so a holder may see who invited them
  select coalesce((select jsonb_build_object('ok', used_at is null and expires_at > now(), 'from', (select display_name from public.profiles where id = created_by))
    from private.invites where code_hash = private.hash_code(p_code)), '{"ok": false}'::jsonb)
$$;

create function public.use_recovery_code(p_email text, p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  delete from private.recovery_codes r using auth.users a where a.id = r.user_id and lower(a.email) = lower(trim(p_email)) and r.code_hash = private.hash_code(p_code) returning r.user_id into u;
  if u is not null then delete from auth.sessions where user_id = u; end if;
  return u;
end $$;

-- The only door in: an account cannot exist without a live invitation.
create function private.guard_signup() returns trigger language plpgsql security definer set search_path = '' as $$
declare h text := private.hash_code(coalesce(new.raw_user_meta_data->>'invite_code', ''));
begin
  perform pg_advisory_xact_lock(hashtextextended('signup', 3));
  if (select count(*) from public.profiles) >= 2 then raise exception 'club_full'; end if;
  update private.invites set used_at = now(), used_by = new.id where code_hash = h and used_at is null and expires_at > now();
  if not found then raise exception 'invite_needed'; end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'invite_code';
  return new;
end $$;
create trigger lwc_guard_signup before insert on auth.users for each row execute function private.guard_signup();

create function private.welcome() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, timezone) values (new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), 'Friend'), 40),
    coalesce(nullif(new.raw_user_meta_data->>'timezone', ''), 'America/Chicago'));
  insert into public.friendship (user_one_id) values (null) on conflict (singleton) do nothing;
  if exists (select 1 from public.friendship where user_one_id is null) then update public.friendship set user_one_id = new.id;
  else update public.friendship set user_two_id = new.id; end if;
  update public.friendship set status = case when user_one_id is not null and user_two_id is not null then 'active' else 'waiting' end;
  insert into public.reminders (user_id, reminder_type, scheduled_time, enabled) values
    (new.id, 'daily_checkin', '17:30', false), (new.id, 'sunday_goals', '09:00', true),
    (new.id, 'saturday_wrapup', '18:00', true), (new.id, 'monthly_recap', '09:30', true);
  insert into public.health_connections (user_id, enabled) values (new.id, false);
  perform private.fill_library(new.id);
  return new;
end $$;
create trigger lwc_welcome after insert on auth.users for each row execute function private.welcome();

create function private.fill_library(p_user uuid) returns void language sql set search_path = '' as $$
  insert into public.message_library (user_id, category, content, is_custom) select p_user, c, t, false from (values
    ('kudos', 'LOOK AT YOU GO!!!'), ('kudos', 'Proud of you, bestie!'), ('kudos', 'You showed up for yourself today.'), ('kudos', 'The little wins are adding up!'),
    ('motivation', 'You don''t need a perfect workout. You just need to start.'), ('motivation', 'A little movement is still movement.'),
    ('motivation', 'Future you is going to be so glad you showed up.'), ('motivation', 'You''ve got this. One step at a time.'),
    ('reminders', 'Bestie, checking in on your movement plans.'), ('reminders', 'Friendly reminder: you deserve a little time for yourself today.'),
    ('reminders', 'Have we moved our bodies yet?'), ('reminders', 'No pressure. Just a little nudge from your favorite accountability partner.'),
    ('support', 'A difficult week doesn''t erase your progress.'), ('support', 'Rest is productive, too.'), ('support', 'We can always start again.'),
    ('support', 'I''m cheering for you regardless of what the rings say.'),
    ('boost', 'PROUD OF YOU!'), ('boost', 'YOU DID THE THING!'), ('boost', 'Look at you showing up for yourself!'), ('boost', 'That''s my girl!'),
    ('boost', 'Little wins add up!'), ('boost', 'Sending you the biggest virtual hug!'), ('boost', 'HECK YES BESTIE!'),
    ('boost', 'Keep that momentum going!'), ('boost', 'You deserve to feel proud!'),
    ('celebrations', 'HECK YES BESTIE! 💗'), ('celebrations', 'Doing a tiny happy dance for you right now.'), ('celebrations', 'Put this one in the scrapbook.'),
    ('silly', 'Your couch called. It misses you. Don''t call back yet.'), ('silly', 'Official notice: you are my favorite person who owns sneakers.'),
    ('silly', 'I told my plants about you. They''re very impressed.'),
    ('just_because', 'Just a reminder that you''re doing better than you think.'), ('just_because', 'Your only assignment today is to be kind to yourself.'),
    ('just_because', 'Proud to be your accountability buddy.'), ('just_because', 'You don''t have to earn a rest day.'), ('just_because', 'I''m always rooting for you.'),
    ('just_because', 'A little reminder that you''re a whole lot of wonderful.'), ('just_because', 'Whatever today looks like, I''m glad we''re doing this together.')
  ) v(c, t) on conflict do nothing
$$;
create function public.restore_library() returns void language sql security definer set search_path = '' as $$ select private.fill_library(private.me()) $$;

-- ---------------------------------------------------------------- push and reminders

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me();
begin
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
create function public.push_public_key() returns text language sql stable security definer set search_path = '' as $$
  select value from private.config where key = 'vapid_public'
$$;
create function public.test_push() returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me();
begin
  if exists (select 1 from public.notifications where user_id = me and kind = 'test' and created_at > now() - interval '10 seconds') then return; end if;
  perform private.notify(me, null, 'test', '🌷 It works!', 'Little wins will show up right here.', '/', true, true);
end $$;

-- For the push function only (service role).
create function public.push_config(p_public text default null, p_private text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_public is not null then
    insert into private.config values ('vapid_public', p_public), ('vapid_private', p_private) on conflict do nothing;
  end if;
  return (select jsonb_object_agg(key, value) from private.config);
end $$;
create function public.take_pushes() returns jsonb language sql security definer set search_path = '' as $$
  with taken as (update public.notifications set push_state = 'taken' where id in (
      select id from public.notifications where push_state = 'pending' order by created_at limit 50 for update skip locked)
    returning id, user_id, title, body, url, created_at)
  select coalesce(jsonb_agg(jsonb_build_object('title', t.title, 'body', t.body, 'url', t.url, 'tag', t.id,
    'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]') from taken t join public.push_subscriptions s using (user_id)
  where t.created_at > now() - interval '2 hours'
$$;

create function private.send_reminders() returns void language plpgsql set search_path = '' as $$
declare r record;
begin
  for r in select m.*, n.local_now::date as d from public.reminders m
    join (select id, private.clock() at time zone timezone as local_now from public.profiles) n on n.id = m.user_id
    where m.enabled and m.last_sent_on is distinct from n.local_now::date
      and n.local_now >= n.local_now::date + m.scheduled_time and n.local_now < n.local_now::date + m.scheduled_time + interval '2 hours'
      and case m.reminder_type when 'sunday_goals' then extract(dow from n.local_now) = 0 when 'saturday_wrapup' then extract(dow from n.local_now) = 6
        when 'monthly_recap' then extract(day from n.local_now) = 1 else true end
  loop
    update public.reminders set last_sent_on = r.d where id = r.id;
    if r.reminder_type = 'daily_checkin' and private.metric(r.user_id, 'active_days', null, r.d, r.d) > 0 then continue; end if;
    perform private.notify(r.user_id, null, 'reminder',
      case r.reminder_type when 'daily_checkin' then '🌼 A little time for you?' when 'sunday_goals' then '🌷 A fresh week is here'
        when 'saturday_wrapup' then '⭐ Your week is almost a memory' else '💌 Your monthly recap is ready' end,
      case r.reminder_type when 'daily_checkin' then 'No pressure. Every little win counts, and rest does too.' when 'sunday_goals' then 'Keep your goals as they are, or change them to fit this week.'
        when 'saturday_wrapup' then 'Take a peek at everything you showed up for.' else 'Come see all the little wins you two collected.' end,
      case r.reminder_type when 'daily_checkin' then '/check-in' when 'sunday_goals' then '/wins' else '/memories' end, true, true);
  end loop;
end $$;

create function private.tick() returns void language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select id from public.profiles order by id loop
    perform private.roll_weeks(u);
    perform private.refresh_month(u, date_trunc('month', private.today(u))::date);
    perform private.refresh_month(u, (date_trunc('month', private.today(u)) - interval '1 month')::date);
  end loop;
  perform private.send_reminders();
end $$;
select cron.schedule('little-wins-tick', '*/5 * * * *', 'select private.tick()');
select cron.schedule('little-wins-tidy', '17 9 * * *', $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$);

-- ---------------------------------------------------------------- health imports

create function private.map_workout(t text) returns text language sql immutable set search_path = '' as $$
  select case
    when k in ('strength', 'walking', 'running', 'cycling', 'cardio', 'hiking', 'yoga', 'pilates', 'mobility', 'other') then k
    when k like '%strength%' or k like '%coretraining%' then 'strength'
    when k like '%walk%' then 'walking' when k like '%run%' then 'running' when k like '%cycl%' or k like '%bik%' then 'cycling'
    when k like '%hik%' then 'hiking' when k like '%yoga%' then 'yoga' when k like '%pilates%' then 'pilates'
    when k like '%flexibility%' or k like '%cooldown%' or k like '%stretch%' or k like '%mindandbody%' then 'mobility'
    when k like '%elliptical%' or k like '%row%' or k like '%stair%' or k like '%interval%' or k like '%cardio%' or k like '%dance%' or k like '%swim%' or k like '%jumprope%' then 'cardio'
    else 'other' end from (select regexp_replace(lower(replace(coalesce(t, ''), 'HKWorkoutActivityType', '')), '[^a-z]', '', 'g') k) x
$$;

-- { daily: [{date, steps, distance_m, exercise_minutes}], workouts: [{id, type, start, end, duration_minutes, steps, distance_m}] }
create function private.import_health(p_user uuid, p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare h public.health_connections; tz text; x jsonb; ex public.activity_logs; v_id uuid; v_at timestamptz; v_min numeric; v_type text; v_date date; v_dup uuid; v_key text;
  st int; di numeric; em numeric; added int := 0; updated int := 0; same int := 0; dups int := 0; skipped int := 0; dates date[] := '{}'; ids uuid[] := '{}'; v_first text := ''; ok boolean;
begin
  perform private.lock_user(p_user);
  select * into h from public.health_connections where user_id = p_user;
  if not h.enabled then
    insert into public.sync_history (user_id, source, status, message) values (p_user, 'apple_health', 'failed', 'Apple Health imports are switched off in settings.');
    return jsonb_build_object('ok', false, 'error', 'imports_off');
  end if;
  if (select count(*) from public.sync_history where user_id = p_user and synced_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('ok', false, 'error', 'too_many_syncs');
  end if;
  select timezone into tz from public.profiles where id = p_user;
  if jsonb_typeof(coalesce(p->'daily', '[]')) <> 'array' or jsonb_typeof(coalesce(p->'workouts', '[]')) <> 'array'
    or jsonb_array_length(coalesce(p->'daily', '[]')) > 400 or jsonb_array_length(coalesce(p->'workouts', '[]')) > 1000 then
    insert into public.sync_history (user_id, source, status, message) values (p_user, 'apple_health', 'failed', 'The data was not in a shape we understand.');
    return jsonb_build_object('ok', false, 'error', 'bad_format');
  end if;

  for x in select * from jsonb_array_elements(coalesce(p->'daily', '[]')) loop
    begin  -- one bad item never spoils the rest
      v_date := coalesce((x->>'date')::date, private.today(p_user));  -- a shortcut may leave the date out, meaning today
      st := case when h.allow_steps then round((x->>'steps')::numeric)::int end;
      di := case when h.allow_distance then (x->>'distance_m')::numeric end;
      em := case when h.allow_exercise_minutes then (x->>'exercise_minutes')::numeric end;
      if v_date is null or v_date > private.today(p_user) + 1 or v_date < private.today(p_user) - 1830 or coalesce(st, di, em) is null then skipped := skipped + 1; continue; end if;
      select * into ex from public.activity_logs where user_id = p_user and source = 'apple_health' and activity_type = 'daily_total' and local_date = v_date;
      if ex.id is null then
        insert into public.activity_logs (user_id, activity_type, activity_date, timezone, local_date, steps, distance_m, exercise_minutes, session_count, source, external_activity_id)
          values (p_user, 'daily_total', v_date::timestamp at time zone tz, tz, v_date, st, di, em, 0, 'apple_health', 'day:' || v_date);
        added := added + 1; dates := dates || v_date;
      elsif (ex.steps, ex.distance_m, ex.exercise_minutes) is distinct from (coalesce(st, ex.steps), coalesce(di, ex.distance_m), coalesce(em, ex.exercise_minutes)) then
        update public.activity_logs set steps = coalesce(st, steps), distance_m = coalesce(di, distance_m), exercise_minutes = coalesce(em, exercise_minutes), updated_at = private.clock() where id = ex.id;
        updated := updated + 1; dates := dates || v_date;
      else same := same + 1; end if;
    exception when others then skipped := skipped + 1; v_first := 'Some items had values we could not read.'; end;
  end loop;

  for x in select * from jsonb_array_elements(coalesce(p->'workouts', '[]')) order by value->>'start' loop
    begin
      if not h.allow_workouts then skipped := skipped + 1; continue; end if;
      v_at := (x->>'start')::timestamptz; v_type := private.map_workout(x->>'type');
      v_min := round(coalesce((x->>'duration_minutes')::numeric, extract(epoch from (x->>'end')::timestamptz - v_at) / 60), 1);
      v_key := coalesce(nullif(x->>'id', ''), 'workout:' || extract(epoch from v_at)::bigint || ':' || v_type);
      if v_at is null or v_min is null or v_min <= 0 or v_at > private.clock() + interval '1 hour' or v_at < private.clock() - interval '5 years'
        or exists (select 1 from private.deleted_imports d where d.user_id = p_user and d.source = 'apple_health' and d.external_activity_id = v_key) then skipped := skipped + 1; continue; end if;
      v_date := (v_at at time zone tz)::date;
      st := case when h.allow_steps then round((x->>'steps')::numeric)::int end; di := case when h.allow_distance then (x->>'distance_m')::numeric end;
      select * into ex from public.activity_logs where user_id = p_user and source = 'apple_health' and external_activity_id = v_key;
      if ex.id is not null then
        if (ex.activity_type, ex.activity_date, ex.duration_minutes) is distinct from (v_type, v_at, v_min) then
          update public.activity_logs set activity_type = v_type, activity_date = v_at, duration_minutes = v_min,
            local_date = (v_at at time zone timezone)::date, updated_at = private.clock() where id = ex.id returning local_date into v_date;
          updated := updated + 1; dates := dates || v_date || ex.local_date; ids := ids || ex.id;
        else same := same + 1; end if;
        continue;
      end if;
      v_dup := private.find_duplicate(p_user, v_type, v_at, v_min, null);
      insert into public.activity_logs (user_id, activity_type, activity_date, timezone, local_date, duration_minutes, steps, distance_m, source, external_activity_id, counts, duplicate_of)
        values (p_user, v_type, v_at, tz, v_date, v_min, st, di, 'apple_health', v_key, v_dup is null, v_dup) returning id into v_id;
      if v_dup is null then added := added + 1; dates := dates || v_date; ids := ids || v_id; else dups := dups + 1; end if;
    exception when others then skipped := skipped + 1; v_first := 'Some items had values we could not read.'; end;
  end loop;

  if cardinality(dates) > 0 then perform private.after_change(p_user, dates, ids, added > 0); end if;
  update public.health_connections set last_sync_at = private.clock() where user_id = p_user;
  insert into public.sync_history (user_id, source, status, added, updated, unchanged, duplicates, skipped, message)
    values (p_user, 'apple_health', case when v_first <> '' then 'partial' else 'ok' end, added, updated, same, dups, skipped, v_first);
  return jsonb_build_object('ok', true, 'added', added, 'updated', updated, 'unchanged', same, 'duplicates', dups, 'skipped', skipped);
end $$;

-- For a signed-in companion app.
create function public.import_activities(p jsonb) returns jsonb language sql security definer set search_path = '' as $$
  select private.import_health(private.me(), p)
$$;
-- For an Apple Shortcut, which holds a personal key instead of a sign-in.
create function public.import_with_key(p_key text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  select user_id into u from public.health_connections where token_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if u is null then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  return private.import_health(u, p);
end $$;
create function public.new_health_key() returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); k text := 'lw_' || encode(extensions.gen_random_bytes(24), 'hex');
begin
  update public.health_connections set token_hash = encode(extensions.digest(k, 'sha256'), 'hex'), token_created_at = now(), enabled = true where user_id = me;
  return k;
end $$;
create function public.disconnect_health(p_delete_data boolean) returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); d date[];
begin
  perform private.lock_user(me);
  update public.health_connections set token_hash = null, token_created_at = null, enabled = false where user_id = me;
  if p_delete_data then
    select array_agg(distinct local_date) into d from public.activity_logs where user_id = me and source = 'apple_health';
    delete from public.activity_logs where user_id = me and source = 'apple_health';
    if d is not null then perform private.after_change(me, d, '{}', false); end if;
  end if;
end $$;

-- ---------------------------------------------------------------- who may call what

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_friend(uuid), private.can_view_file(text) to authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.save_goals(jsonb), public.add_custom_progress(uuid, numeric), public.save_activity(jsonb), public.delete_activity(uuid),
  public.count_activity(uuid, boolean), public.save_daily_steps(date, int), public.share_activity(uuid, boolean, boolean, boolean), public.home(),
  public.send_love(jsonb), public.open_message(uuid), public.check_in_today(text, text), public.start_challenge(jsonb), public.answer_challenge(uuid, text),
  public.end_challenge(uuid), public.month_recap(date), public.create_invite(), public.new_recovery_code(), public.restore_library(),
  public.save_push_subscription(text, text, text), public.push_public_key(), public.test_push(), public.import_activities(jsonb),
  public.new_health_key(), public.disconnect_health(boolean) to authenticated;
grant execute on function public.invite_status(text), public.import_with_key(text, jsonb) to anon, authenticated;
grant execute on function public.use_recovery_code(text, text), public.push_config(text, text), public.take_pushes() to service_role;
