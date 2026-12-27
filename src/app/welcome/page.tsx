'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Rings } from '@/components/Rings'
import { Art } from '@/components/Art'
import { Card, Field } from '@/components/ui'
import { useClub } from '@/lib/club'
import { supabase } from '@/lib/supabase'

export default function Welcome() {
  const { session } = useClub(), router = useRouter()
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { if (session) router.replace('/') }, [session, router])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    if (error) { setBusy(false); setError(error.message.includes('Invalid') ? 'That email and password don’t match. Try again?' : 'We couldn’t sign you in. Check your connection and try again.') }
  }
  return (
    <>
      <div className="mb-8 text-center">
        <Rings className="mx-auto w-40" label="Three activity rings" rings={[{ name: '', color: 'lavender', percentage: 82 }, { name: '', color: 'peach', percentage: 64 }, { name: '', color: 'sage', percentage: 91 }]}><Art name="tulip" className="size-9" move /></Rings>
        <h1 className="mt-4 text-3xl font-extrabold">The Little Wins Club</h1><p className="mt-1 text-lg">Two best friends. Every little win counts.</p>
      </div>
      <Card tape="pink">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email"><input className="field" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
          <Field label="Password"><input className="field" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>
          {error && <p role="alert" className="rounded-2xl bg-butter px-4 py-2">{error}</p>}
          <button className="btn btn-main w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
        <p className="mt-4 text-center"><Link className="font-bold underline underline-offset-4" href="/reset">Forgot your password?</Link></p>
      </Card>
      <p className="mt-6 text-center text-soft">This is a private club for two. New here? Open the invitation link your bestie sent you.</p>
    </>
  )
}
