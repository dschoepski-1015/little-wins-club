// Creates the two accounts from an invitation, and resets a password with a recovery code.
// It uses the admin API so that no confirmation email is needed: the invitation is the proof.
import { createClient } from 'npm:@supabase/supabase-js@2'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  let b: Record<string, unknown>
  try { b = await req.json() } catch { return reply({ error: 'Something was missing. Try again?' }, 400) }
  const email = text(b.email, 200).toLowerCase()
  const password = typeof b.password === 'string' ? b.password : ''
  const code = text(b.code, 60)
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply({ error: 'That email address doesn’t look right.' }, 400)
  if (password.length < 10 || password.length > 72) return reply({ error: 'Pick a password with 10 to 72 characters.' }, 400)

  if (b.action === 'join') {
    const { data: invite } = await admin.rpc('invite_status', { p_code: code })
    if (!invite?.ok) return reply({ error: 'This invitation has been used or has expired. Ask for a new link.' }, 403)
    const { error } = await admin.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { invite_code: code, display_name: text(b.name, 40), timezone: text(b.timezone, 60) },
    })
    if (error) {
      console.error('join failed:', error.message)
      return reply({ error: /registered|exists/i.test(error.message) ? 'That email already has an account. Try signing in.' : 'We couldn’t set up your account. Check the link and try again.' }, 400)
    }
    return reply({ ok: true })
  }
  if (b.action === 'reset') {
    const { data: user } = await admin.rpc('use_recovery_code', { p_email: email, p_code: code })
    if (!user) return reply({ error: 'That email and recovery code don’t match. Codes work once.' }, 403)
    const { error } = await admin.auth.admin.updateUserById(user, { password })
    if (error) { console.error('reset failed:', error.message); return reply({ error: 'That password wasn’t accepted. Ask whoever runs the club to help.' }, 400) }
    return reply({ ok: true })
  }
  return reply({ error: 'Unknown request.' }, 400)
})
