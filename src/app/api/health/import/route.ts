import { createClient } from '@supabase/supabase-js'

// The door for Apple Health data: an iOS Shortcut today, a companion app later.
// The personal key is checked, and every rule applied, inside the database.
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })

export async function POST(req: Request) {
  // Pasting by hand can drop or double the word Bearer, so both are fine.
  const key = /^(?:Bearer\s+)*(lw_[0-9a-f]{48})\s*$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.toLowerCase()
  if (!key) return fail(401, 'Add your key in an Authorization header.')
  const raw = await req.text()
  if (raw.length > 1_000_000) return fail(413, 'That is too much at once. Send fewer days.')
  let body: Record<string, unknown>
  try { body = JSON.parse(raw) } catch { return fail(400, 'The body has to be JSON.') }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'The body has to be a JSON object.')
  // The simple form a Shortcut sends: { "steps": 8123 }. Numbers may arrive as text such as "8,123.0".
  if (body.steps !== undefined && body.daily === undefined) {
    const text = String(body.steps).replace(/[,\s]/g, '')
    const steps = Number(text)
    // A locked phone can send a blank. That must not count as zero and wipe out the day's total.
    if (text === '' || !Number.isFinite(steps)) return fail(400, 'Steps has to be a number.')
    body = { daily: [{ date: body.date, steps }] }
  }
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_KEY!, { auth: { persistSession: false } })
  const { data, error } = await db.rpc('import_with_key', { p_key: key, p: { daily: body.daily ?? [], workouts: body.workouts ?? [] } })
  if (error) { console.error('import failed', error.code); return fail(500, 'We could not save that. Try again later.') }
  return Response.json(data, { status: data.ok ? 200 : data.error === 'bad_key' ? 401 : data.error === 'too_many_syncs' ? 429 : 400 })
}
