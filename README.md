# The Little Wins Club

A private accountability journal for two best friends. Individual goals, shared celebrations. Every little win counts.

Next.js, React, TypeScript, Tailwind and Motion on Vercel. Accounts, data, photos and live updates on Supabase.

## Where things are

| Path | What it does |
| --- | --- |
| `src/app/` | The pages: home, my wins, check in, a little love, memories, settings, and the front door |
| `src/lib/words.ts` | Goal types, activity types, challenge ideas and celebration wording. Start here to change the tone |
| `src/components/Art.tsx` | The stickers and avatars |
| `supabase/migrations/` | Tables, privacy rules, goal maths, weekly reset. The rules live here, not in the browser |
| `supabase/functions/account` | Creates the two accounts from an invitation, and resets a password with a recovery code |
| `supabase/functions/push` | Sends phone notifications |
| `docs/ARCHITECTURE.md` | How it works, platform limits, the Apple Health approach, and the phases |

## Settings (Vercel environment variables)

`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_KEY` (the publishable key; the build refuses a secret one).

## Setting up a new Supabase project

1. Apply both files in `supabase/migrations/`, then deploy both functions with JWT checking off (they check callers themselves).
2. Point the database at the functions and the site:
   `insert into private.config values ('functions_url', 'https://<ref>.supabase.co/functions/v1'), ('site_url', 'https://<site>');`
3. Make the first invitation, then open `https://<site>/join#<code>`:
   `insert into private.invites (code_hash, expires_at) values (private.hash_code('<a long random code>'), now() + interval '7 days');`

The second person is invited from Settings inside the app.

## Checks

With a local Supabase running: `npm run test:rules` covers goal maths, weekly resets, duplicates and privacy. `npm run test:app` walks through the app as two people on two phones.
