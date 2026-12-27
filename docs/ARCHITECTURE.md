# Architecture and plan

## How it fits together

- **The database owns the rules.** Goal progress, weekly resets, celebrations, streaks and records are Postgres functions. The browser never calculates or writes a result, so both phones always agree.
- **Reads are private by default.** Row-level security lets a person read only their own goals, activity, history and records. A friend's view comes from `home()`, which returns goal names and percentages and leaves out totals, targets, activity types, durations, notes and photos.
- **Writes go through functions** that act only as the signed-in person.
- **Live updates** use Supabase Realtime on celebrations, messages, notifications and daily hellos. Those rows hold no workout details.

## Decisions worth knowing

| Topic | Rule |
| --- | --- |
| Weeks | Sunday to Saturday in each person's own time zone. An entry keeps the day it was logged on even if the time zone changes later |
| Weekly reset | `private.roll_weeks()` files finished weeks and opens the new one. It runs every 5 minutes and whenever the app opens, and running it twice changes nothing |
| Midweek changes | Version 1 of each goal is kept in `goal_versions` with every later change and its date. Counting something different sets the old goal aside with its progress and starts a new one |
| Finished weeks | Goals are locked. A late entry updates that week's progress against that week's goals, and the week says so |
| Daily goals | The ring shows today. The week counts days the target was met, out of a number of days the person picks |
| Steps | A day's total already includes steps from walks, so the larger number is used, never the sum |
| Cardio minutes | Cardio, running, cycling and hiking |
| Celebrations | Each has a unique key, so repeating a sync cannot repeat a celebration. Correcting an entry takes back anything it no longer supports |
| Sharing | One entry at a time, with separate choices for the note and the photo. Imported health records cannot be shared at all |
| Sign-up | A database trigger refuses any account without a live invitation, and refuses a third account |

## Platform limits

- A website cannot read Apple Health. Only an app on the phone can.
- iPhones deliver web notifications only after the site is added to the Home Screen. They do not support vibration from websites.
- Supabase's built-in email reaches only the project's own team, so accounts use invitations and recovery codes instead of email. Email notifications need an email service first.
- Large GIF libraries need a paid or registered service, so the app has its own stickers and accepts GIFs from the phone.

## Apple Health

`POST /api/health/import` with `Authorization: Bearer <personal key>`:

```json
{
  "daily": [{ "date": "2026-12-27", "steps": 8123, "distance_m": 5400, "exercise_minutes": 32 }],
  "workouts": [{ "id": "<HealthKit UUID>", "type": "HKWorkoutActivityTypeRunning", "start": "2026-12-27T14:00:00Z", "end": "2026-12-27T14:30:00Z" }]
}
```

`{ "steps": 8123 }` alone means today's total, which is what an iOS Shortcut can send now.

The database checks the key, drops any metric the person has not allowed, recognises data it has already seen, and sets aside workouts that look like a manual entry. Every sync is recorded.

A companion iPhone app would sign in with Supabase, ask HealthKit for read access to each metric, watch for changes with `HKObserverQuery` and `HKAnchoredObjectQuery`, and call `import_activities()` with the same data. It needs a Mac with Xcode and an Apple Developer membership. It has not been built.

## Phases

1. **Working application**: built.
2. **Social experience**: built.
3. **Fitness integrations**: import door, permissions, duplicate detection and sync history are built. The Shortcut route needs testing on a real iPhone. The companion app is not started.
4. **Long-term accountability**: built. Email notifications are not started.
