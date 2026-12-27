'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Card, Field } from '@/components/ui'
import { account } from '@/lib/supabase'

export default function Reset() {
  const [f, setF] = useState({ email: '', code: '', password: '' }), [error, setError] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(x => ({ ...x, [k]: e.target.value }))
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); const p = await account({ action: 'reset', ...f }); setBusy(false); if (p) setError(p); else setDone(true) }
  if (done) return <Card tape="sage"><h1 className="text-2xl font-extrabold">All set</h1><p className="my-3">Your new password works now. Your recovery code has been used, so make a new one in settings once you’re in.</p><Link className="btn btn-main w-full" href="/welcome">Sign in</Link></Card>
  return (
    <Card tape="lavender"><h1 className="mb-1 text-2xl font-extrabold">Get back in</h1><p className="mb-4 text-soft">Use the recovery code you saved when you joined.</p>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email"><input className="field" type="email" required autoComplete="username" value={f.email} onChange={set('email')} /></Field>
        <Field label="Recovery code"><input className="field font-mono uppercase" required autoComplete="off" value={f.code} onChange={set('code')} /></Field>
        <Field label="New password" hint="At least 10 characters."><input className="field" type="password" required minLength={10} maxLength={72} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
        {error && <p role="alert" className="rounded-2xl bg-butter px-4 py-2">{error}</p>}
        <button className="btn btn-main w-full" disabled={busy}>Save new password</button>
      </form>
      <p className="mt-4 text-center"><Link className="font-bold underline underline-offset-4" href="/welcome">Back to sign in</Link></p></Card>
  )
}
