-- Challenges that follow each friend's own goals, more things to count, and a choice of dates.

alter table public.challenges drop constraint challenges_challenge_type_check, drop constraint challenges_mode_check;
alter table public.challenges
  add constraint challenges_challenge_type_check check (challenge_type in ('active_days', 'workouts', 'minutes', 'walks', 'new_movement',
    'all_goals', 'workout_minutes', 'gym_sessions', 'steps', 'strength_sessions', 'cardio_minutes', 'walking_sessions', 'walking_days')),
  -- 'goals': each friend works toward their own goal, and progress is a percentage of it
  add constraint challenges_mode_check check (mode in ('together', 'each', 'goals')),
  add constraint challenges_all_goals_check check (challenge_type <> 'all_goals' or mode = 'goals'),
  add constraint challenges_goals_check check (mode <> 'goals' or (target = 100
    and challenge_type not in ('workouts', 'minutes', 'walks', 'new_movement') and extract(dow from start_date) = 0 and (end_date - start_date + 1) % 7 = 0));
-- Four weeks of steps for two can pass the old limit.
alter table public.challenges drop constraint challenges_target_check;
alter table public.challenges add constraint challenges_target_check check (target > 0 and target <= 2000000);

-- How far someone is through their own goals of one type, or all of them, across whole weeks (0 to 100).
create function private.goal_share(p_user uuid, p_type text, p_from date, p_to date) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(x.pct), 0) / ((p_to - p_from + 1) / 7) from (
    select least(completion_percentage, 100) as pct from public.weekly_summaries
      where p_type = 'all_goals' and user_id = p_user and week_start between p_from and p_to
    union all
    select avg(least(completion_percentage, 100)) from public.goal_progress
      where p_type <> 'all_goals' and user_id = p_user and goal_type = p_type and active and week_start between p_from and p_to
      group by week_start) x
$$;

create or replace function private.refresh_challenges(p_user uuid) returns void language plpgsql set search_path = '' as $$
declare c public.challenges; v numeric; v_pct numeric;
begin
  for c in select ch.* from public.challenges ch join public.challenge_progress cp on cp.challenge_id = ch.id
    where cp.user_id = p_user and cp.response = 'joined' and ch.active and private.today(p_user) between ch.start_date and ch.end_date + 7
  loop
    v := case
      when c.mode = 'goals' then private.goal_share(p_user, c.challenge_type, c.start_date, c.end_date)
      when c.challenge_type = 'new_movement' then (select count(distinct a.activity_type) from public.activity_logs a
        where a.user_id = p_user and a.counts and a.activity_type not in ('daily_total', 'other')
          and a.local_date between c.start_date and c.end_date
          and not exists (select 1 from public.activity_logs b where b.user_id = p_user and b.counts
            and b.activity_type = a.activity_type and b.local_date < c.start_date))
      else private.metric(p_user, case c.challenge_type when 'workouts' then 'sessions' when 'minutes' then 'workout_minutes'
        when 'walks' then 'walking_sessions' else c.challenge_type end, null, c.start_date, c.end_date)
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

-- Changing a goal moves a challenge that follows it. Deferred, so the week has been measured again by then.
create function private.goals_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.refresh_challenges(new.user_id);
  return null;
end $$;
create constraint trigger goals_changed after insert on public.goal_versions
  deferrable initially deferred for each row execute function private.goals_changed();

-- Goal types someone has right now. 'custom' goals differ from person to person, so they only count toward 'all_goals'.
create function private.goal_types(p_user uuid) returns text[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct goal_type), '{}') from public.weekly_goals
  where user_id = p_user and active and removed_at is null
    and week_start = (select max(week_start) from public.weekly_goals where user_id = p_user)
$$;

-- What a goal challenge can be about: the kinds of goal both friends have. Never anyone's target.
create function public.challenge_matches() returns text[]
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); friend uuid := private.friend_of(me); mine text[] := private.goal_types(me); theirs text[] := private.goal_types(friend);
begin
  if friend is null then theirs := mine; end if;
  if mine = '{}' or theirs = '{}' then return '{}'; end if;
  return array['all_goals'] || coalesce((select array_agg(t order by t) from unnest(mine) t where t = any(theirs) and t <> 'custom'), '{}');
end $$;

create or replace function public.start_challenge(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := private.me(); friend uuid := private.friend_of(me); v_id uuid; v_name text;
  t text := p->>'challenge_type'; m text := p->>'mode'; v_target numeric := (p->>'target')::numeric;
  v_weeks int := coalesce((p->>'weeks')::int, 1); v_start date := private.week_of(private.today(me)) + case when p->>'start' = 'next' then 7 else 0 end;
begin
  perform pg_advisory_xact_lock(hashtextextended('challenges', 2));
  if (select count(*) from public.challenges where active and end_date >= private.today(me)) >= 5 then raise exception 'Five challenges at once is plenty.'; end if;
  if v_weeks not between 1 and 4 then raise exception 'A challenge can run for one to four weeks.'; end if;
  if m = 'goals' then
    v_target := 100;
    if not t = any(public.challenge_matches()) then raise exception 'You both need that kind of goal first.'; end if;
  elsif t in ('active_days', 'walking_days') and v_target > v_weeks * 7 * (case when m = 'together' then 2 else 1 end) then
    raise exception 'That''s more days than the challenge has.';
  end if;
  insert into public.challenges (created_by, title, description, challenge_type, mode, target, start_date, end_date)
    values (me, trim(p->>'title'), trim(coalesce(p->>'description', '')), t, m, v_target, v_start, v_start + v_weeks * 7 - 1) returning id into v_id;
  insert into public.challenge_progress (challenge_id, user_id, response) values (v_id, me, 'joined');
  if friend is not null then
    insert into public.challenge_progress (challenge_id, user_id) values (v_id, friend);
    select display_name into v_name from public.profiles where id = me;
    perform private.notify(friend, 'challenges', 'challenge', '🌼 ' || v_name || ' started a challenge', trim(p->>'title') || '. Join in, or skip it, no hard feelings.', '/');
  end if;
  perform private.refresh_challenges(me);
end $$;

revoke execute on function private.goal_share(uuid, text, date, date), private.goal_types(uuid), private.goals_changed() from public, anon, authenticated;
revoke execute on function public.challenge_matches() from public, anon, authenticated;
grant execute on function public.challenge_matches() to authenticated;
