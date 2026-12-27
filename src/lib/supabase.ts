import { createClient } from '@supabase/supabase-js'

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost:54321'
export const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_KEY ?? 'missing'
export const supabase = createClient(supabaseUrl, supabaseKey)

/** Joining and password recovery, which happen before anyone is signed in. */
export async function account(body: Record<string, string>): Promise<string | null> {
  try {
    const r = await fetch(`${supabaseUrl}/functions/v1/account`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: supabaseKey }, body: JSON.stringify(body),
    })
    const j = await r.json()
    return r.ok ? null : (j.error ?? 'That didn’t work. Try again?')
  } catch {
    return 'We couldn’t reach the club. Check your connection and try again.'
  }
}
