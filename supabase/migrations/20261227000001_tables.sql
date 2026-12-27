-- The Little Wins Club: tables and row-level security.
-- Rule of thumb: people read their own rows. Anything a friend may see goes
-- through a function that returns only the shareable part.

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------- people

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_url text not null default 'art:tulip' check (char_length(avatar_url) <= 200),
  timezone text not null default 'America/Chicago',
  notification_preferences jsonb not null default jsonb_build_object(
    'push', true, 'celebrations', true, 'boosts', true, 'nudges', true, 'challenges', true,
    'quiet_start', '21:30', 'quiet_end', '07:30',
    'sound', false, 'haptics', true, 'confetti', true),
  created_at timestamptz not null default now()
);

create table public.friendship (
  id uuid primary key default gen_random_uuid(),
  user_one_id uuid references public.profiles on delete set null,
  user_two_id uuid references public.profiles on delete set null,
  status text not null default 'waiting' check (status in ('waiting', 'active')),
  -- there is only ever one friendship in this club
  singleton boolean not null default true unique check (singleton),
  created_at timestamptz not null default now()
);

create table private.invites (
  code_hash text primary key,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid
);

create table private.recovery_codes (
  user_id uuid primary key references public.profiles on delete cascade,
  code_hash text not null,
  created_at timestamptz not null default now()
);

create table private.config (key text primary key, value text not null);
insert into private.config values ('push_secret', encode(extensions.gen_random_bytes(32), 'hex'));

-- ---------------------------------------------------------------- goals

create table public.weekly_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  goal_key uuid not null default gen_random_uuid(),  -- same goal across weeks
  week_start date not null check (extract(dow from week_start) = 0),
  goal_name text not null check (char_length(goal_name) between 1 and 40),
  goal_type text not null check (goal_type in ('workout_minutes', 'gym_sessions', 'steps', 'strength_sessions',
    'cardio_minutes', 'walking_sessions', 'walking_days', 'active_days', 'custom')),
  category text not null,
  target_value numeric not null check (target_value > 0 and target_value <= 1000000),
  unit text not null check (char_length(unit) between 1 and 24),
  frequency text not null check (frequency in ('daily', 'weekly')),
  days_target int not null default 5 check (days_target between 1 and 7),  -- daily goals: how many days make the week
  ring_position int check (ring_position between 1 and 3),
  ring_color text not null check (ring_color in ('lavender', 'peach', 'sage', 'butter', 'pink')),
  description text not null default '' check (char_length(description) <= 200),
  sort int not null default 0,
  active boolean not null default true,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start, goal_key),
  check (ring_position is null or active),
  check (goal_type not in ('active_days', 'walking_days') or (frequency = 'weekly' and target_value <= 7))
);
create unique index weekly_goals_one_per_ring on public.weekly_goals (user_id, week_start, ring_position)
  where ring_position is not null and removed_at is null;

-- Version 1 is the goal as first set for that week. Later versions are adjustments.
create table public.goal_versions (
  goal_id uuid not null references public.weekly_goals on delete cascade,
  version int not null,
  user_id uuid not null references public.profiles on delete cascade,
  config jsonb not null,
  effective_date date not null,
  is_midweek boolean not null default false,
  changed_at timestamptz not null default now(),
  primary key (goal_id, version)
);

-- Live progress for this week, and the frozen snapshot for finished weeks.
create table public.goal_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  goal_id uuid not null unique references public.weekly_goals on delete cascade,
  week_start date not null,
  week_end date not null,
  goal_name text not null,
  category text not null,
  goal_type text not null,
  target_value numeric not null,
  unit text not null,
  frequency text not null,
  days_target int not null,
  ring_position int,
  ring_color text not null,
  active boolean not null,
  current_value numeric not null default 0,          -- weekly goals: total. daily goals: days the target was met.
  completion_percentage numeric not null default 0,  -- of the whole week; can pass 100
  today_value numeric,                                -- daily goals, this week only
  today_percentage numeric,
  finalized_at timestamptz,
  recalculated_at timestamptz                         -- set when a finished week's log is edited later
);
create index goal_progress_user_week on public.goal_progress (user_id, week_start);

-- ---------------------------------------------------------------- activity

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  activity_type text not null check (activity_type in ('strength', 'walking', 'running', 'cycling', 'cardio',
    'hiking', 'yoga', 'pilates', 'mobility', 'other', 'daily_total')),
  activity_date timestamptz not null,
  timezone text not null,
  local_date date not null,  -- the day it counted for, fixed when logged
  duration_minutes numeric check (duration_minutes >= 0 and duration_minutes <= 1440),
  steps int check (steps >= 0 and steps <= 200000),
  distance_m numeric check (distance_m >= 0 and distance_m <= 1000000),
  exercise_minutes numeric check (exercise_minutes >= 0 and exercise_minutes <= 1440),
  session_count int not null default 1 check (session_count between 0 and 10),
  at_gym boolean not null default false,
  notes text not null default '' check (char_length(notes) <= 2000),
  photo_url text,
  source text not null default 'manual' check (source in ('manual', 'apple_health')),
  external_activity_id text check (char_length(external_activity_id) <= 200),
  counts boolean not null default true,  -- false for a suspected duplicate, until its owner says otherwise
  duplicate_of uuid references public.activity_logs on delete set null,
  shared_with_friend boolean not null default false,
  share_notes boolean not null default false,
  share_photo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source, external_activity_id),
  -- imported health records can never be shared
  check (source = 'manual' or not shared_with_friend),
  check (shared_with_friend or not (share_notes or share_photo))
);
create index activity_logs_user_date on public.activity_logs (user_id, local_date);
create unique index one_daily_total on public.activity_logs (user_id, source, local_date) where activity_type = 'daily_total';

create table public.custom_goal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  goal_key uuid not null,
  local_date date not null,
  amount numeric not null check (amount <> 0 and abs(amount) <= 1000000),
  created_at timestamptz not null default now()
);
create index custom_goal_entries_key on public.custom_goal_entries (user_id, goal_key, local_date);

create table public.weekly_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  week_start date not null,
  completed_goals int not null default 0,
  total_goals int not null default 0,
  completion_percentage numeric not null default 0,
  workout_minutes numeric not null default 0,
  activity_sessions int not null default 0,
  active_days int not null default 0,
  average_steps numeric,
  finalized_at timestamptz,
  unique (user_id, week_start)
);

create table public.monthly_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  month date not null check (extract(day from month) = 1),
  total_workout_minutes numeric not null default 0,
  total_sessions int not null default 0,
  average_steps numeric,
  active_days int not null default 0,
  goal_completion_percentage numeric,
  top_activity text,
  updated_at timestamptz not null default now(),
  unique (user_id, month)
);

create table public.personal_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  record_type text not null,
  record_value numeric not null,
  achieved_at date not null,
  unique (user_id, record_type)
);

-- ---------------------------------------------------------------- challenges

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references public.profiles on delete set null,
  title text not null check (char_length(title) between 1 and 60),
  description text not null default '' check (char_length(description) <= 200),
  challenge_type text not null check (challenge_type in ('active_days', 'workouts', 'minutes', 'walks', 'new_movement')),
  mode text not null check (mode in ('together', 'each')),  -- one shared total, or the same target for each friend
  target numeric not null check (target > 0 and target <= 100000),
  start_date date not null,
  end_date date not null,
  active boolean not null default true,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  check (end_date >= start_date and end_date <= start_date + 31)
);

create table public.challenge_progress (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  response text not null default 'invited' check (response in ('invited', 'joined', 'skipped')),
  progress numeric not null default 0,
  unique (challenge_id, user_id)
);

-- ---------------------------------------------------------------- friendship

-- Holds only what a friend may see. The private columns at the end are not readable through the API.
create table public.celebrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('activity', 'ring_progress', 'ring_closed', 'goal_completed', 'all_goals',
    'record', 'milestone', 'challenge', 'together')),
  milestone int,
  label text,        -- public wording for milestones and challenges
  ring_color text,
  created_at timestamptz not null default now(),
  dedupe_key text not null unique,
  activity_id uuid references public.activity_logs on delete cascade,
  goal_key uuid,
  week_start date,
  on_date date
);
create index celebrations_recent on public.celebrations (created_at desc);

create table public.messages (
  id uuid primary key,  -- made on the sender's device, so a retry cannot send twice
  sender_id uuid not null references public.profiles on delete cascade,
  recipient_id uuid not null references public.profiles on delete cascade,
  message_type text not null check (message_type in ('boost', 'kudos', 'motivation', 'support', 'nudge',
    'sticker', 'celebration', 'message', 'jar')),
  content text not null default '' check (char_length(content) <= 500),
  sticker_url text check (char_length(sticker_url) <= 200),  -- 'art:<name>' or a file in storage
  celebration_id uuid references public.celebrations on delete set null,
  reply_to uuid references public.messages on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (content <> '' or sticker_url is not null)
);
create index messages_recent on public.messages (created_at desc);

create table public.message_library (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  category text not null check (category in ('kudos', 'motivation', 'reminders', 'support', 'silly', 'celebrations', 'just_because', 'boost')),
  content text not null check (char_length(content) between 1 and 300),
  is_custom boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, category, content)
);

create table public.daily_checkins (
  user_id uuid not null references public.profiles on delete cascade,
  local_date date not null,
  mood text not null check (mood in ('sunny', 'good', 'okay', 'tired', 'tender')),
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now(),
  primary key (user_id, local_date)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  url text not null default '/',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  push_state text not null default 'none' check (push_state in ('none', 'pending', 'taken'))
);
create index notifications_user on public.notifications (user_id, created_at desc);

create table public.push_subscriptions (
  endpoint text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  user_id uuid not null references public.profiles on delete cascade,
  p256dh text not null check (char_length(p256dh) <= 200),
  auth text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);

create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  reminder_type text not null check (reminder_type in ('daily_checkin', 'sunday_goals', 'saturday_wrapup', 'monthly_recap')),
  scheduled_time time not null,
  enabled boolean not null,
  last_sent_on date,
  unique (user_id, reminder_type)
);

-- ---------------------------------------------------------------- health imports

create table public.health_connections (
  user_id uuid primary key references public.profiles on delete cascade,
  enabled boolean not null default true,
  allow_steps boolean not null default true,
  allow_workouts boolean not null default true,
  allow_distance boolean not null default false,
  allow_exercise_minutes boolean not null default false,
  token_hash text unique,
  token_created_at timestamptz,
  last_sync_at timestamptz
);

create table public.sync_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  source text not null,
  synced_at timestamptz not null default now(),
  status text not null check (status in ('ok', 'partial', 'failed')),
  added int not null default 0,
  updated int not null default 0,
  unchanged int not null default 0,
  duplicates int not null default 0,
  skipped int not null default 0,
  message text not null default ''
);
create index sync_history_user on public.sync_history (user_id, synced_at desc);

-- Imported items a person deleted, so the next sync does not bring them back.
create table private.deleted_imports (
  user_id uuid not null references public.profiles on delete cascade,
  source text not null,
  external_activity_id text not null,
  primary key (user_id, source, external_activity_id)
);

-- ---------------------------------------------------------------- access rules

create function private.is_friend(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.friendship
    where (user_one_id = (select auth.uid()) and user_two_id = other)
       or (user_two_id = (select auth.uid()) and user_one_id = other))
$$;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on function private.is_friend(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','friendship','weekly_goals','goal_versions','goal_progress','activity_logs',
    'custom_goal_entries','weekly_summaries','monthly_summaries','personal_records','challenges','challenge_progress',
    'celebrations','messages','message_library','daily_checkins','notifications','push_subscriptions','reminders',
    'health_connections','sync_history'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['weekly_goals','goal_versions','goal_progress','activity_logs','custom_goal_entries',
    'weekly_summaries','monthly_summaries','personal_records','challenge_progress','message_library','notifications',
    'push_subscriptions','reminders','sync_history'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "read own" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
end $$;

grant select, update (display_name, avatar_url, timezone, notification_preferences) on public.profiles to authenticated;
create policy "read own" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "edit own" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

grant select on public.friendship to authenticated;
create policy "members" on public.friendship for select to authenticated using ((select auth.uid()) in (user_one_id, user_two_id));

grant select on public.challenges to authenticated;
create policy "members" on public.challenges for select to authenticated
  using (exists (select 1 from public.friendship where (select auth.uid()) in (user_one_id, user_two_id)));

grant select (id, user_id, kind, milestone, label, ring_color, created_at) on public.celebrations to authenticated;
create policy "both friends" on public.celebrations for select to authenticated
  using (user_id = (select auth.uid()) or private.is_friend(user_id));

grant select on public.messages to authenticated;
create policy "sender and recipient" on public.messages for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));

grant insert (category, content), update (category, content), delete on public.message_library to authenticated;
create policy "add own" on public.message_library for insert to authenticated with check (user_id = (select auth.uid()));
create policy "edit own" on public.message_library for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "delete own" on public.message_library for delete to authenticated using (user_id = (select auth.uid()));

grant select on public.daily_checkins to authenticated;
create policy "both friends" on public.daily_checkins for select to authenticated
  using (user_id = (select auth.uid()) or private.is_friend(user_id));

grant update (read_at) on public.notifications to authenticated;
create policy "mark own" on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant update (scheduled_time, enabled) on public.reminders to authenticated;
create policy "edit own" on public.reminders for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant delete on public.push_subscriptions to authenticated;
create policy "delete own" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

grant select (user_id, enabled, allow_steps, allow_workouts, allow_distance, allow_exercise_minutes, token_created_at, last_sync_at),
  update (enabled, allow_steps, allow_workouts, allow_distance, allow_exercise_minutes) on public.health_connections to authenticated;
create policy "read own" on public.health_connections for select to authenticated using (user_id = (select auth.uid()));
create policy "edit own" on public.health_connections for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- photos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('club', 'club', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

-- Files live at <owner id>/<activity|avatar|love>/<name>.
create function private.can_view_file(path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when split_part(path, '/', 1) = (select auth.uid())::text then true
    when not exists (select 1 from public.friendship f where (select auth.uid()) in (f.user_one_id, f.user_two_id)
      and split_part(path, '/', 1) in (f.user_one_id::text, f.user_two_id::text)) then false
    when split_part(path, '/', 2) in ('avatar', 'love') then true
    when split_part(path, '/', 2) = 'activity' then exists (select 1 from public.activity_logs a
      where a.photo_url = path and a.user_id::text = split_part(path, '/', 1) and a.shared_with_friend and a.share_photo)
    else false end
$$;
revoke all on function private.can_view_file(text) from public, anon;
grant execute on function private.can_view_file(text) to authenticated;

create policy "club read" on storage.objects for select to authenticated
  using (bucket_id = 'club' and private.can_view_file(name));
create policy "club add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'club' and split_part(name, '/', 1) = (select auth.uid())::text
    and split_part(name, '/', 2) in ('activity', 'avatar', 'love'));
create policy "club delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'club' and split_part(name, '/', 1) = (select auth.uid())::text);

alter publication supabase_realtime add table public.messages, public.celebrations, public.notifications, public.daily_checkins;
