'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Art } from '@/components/Art'
import { RecoveryCode } from '@/components/RecoveryCode'
import { Card, Field } from '@/components/ui'
import { account, supabase } from '@/lib/supabase'

export default function Join() {
  const router = useRouter()
  // The code sits after the # so it is never sent to a web server or saved in its logs.
  const [code, setCode] = useState<string | null>(null), [from, setFrom] = useState<string | null>(null), [ok, setOk] = useState<boolean | null>(null)
  const [f, setF] = useState({ name: '', email: '', password: '' }), [error, setError] = useState(''), [busy, setBusy] = useState(false), [joined, setJoined] = useState(false)
  useEffect(() => {
    const c = location.hash.slice(1); setCode(c)
    supabase.rpc('invite_status', { p_code: c }).then(({ data }) => { setOk(!!data?.ok); setFrom(data?.from ?? null) })
  }, [])
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    const problem = await account({ action: 'join', code: code!, ...f, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
    if (problem) { setError(problem); setBusy(false); return }
    const { error } = await supabase.auth.signInWithPassword({ email: f.email.trim(), password: f.password })
    if (error) router.replace('/welcome'); else { history.replaceState(null, '', '/join'); setJoined(true) }
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(x => ({ ...x, [k]: e.target.value }))
  if (joined) return (
    <Card tape="sage"><Art name="star" className="mx-auto size-20" move /><h1 className="my-2 text-center text-2xl font-extrabold">You’re in!</h1>
      <p className="mb-4">One thing before you go. If you ever forget your password, this code gets you back in. Take a screenshot or write it down.</p>
      <RecoveryCode auto /><button className="btn btn-main mt-5 w-full" onClick={() => router.replace('/wins')}>I saved it. Set my goals</button></Card>
  )
  return (
    <>
      <div className="mb-6 text-center"><Art name="heart" className="mx-auto size-24" move /><h1 className="mt-2 text-3xl font-extrabold">{from ? `${from} saved you a seat` : 'Welcome to The Little Wins Club'}</h1><p className="mt-1 text-lg">A private little club for two, for cheering each other on.</p></div>
      {ok === false ? (
        <Card tape="butter"><p>This invitation has been used, has expired, or didn’t copy all the way. Ask your bestie for a new link.</p><Link className="btn btn-main mt-4 w-full" href="/welcome">I already have an account</Link></Card>
      ) : (
        <Card tape="lavender">
          <form onSubmit={submit} className="space-y-4">
            <Field label="Your name"><input className="field" required maxLength={40} autoComplete="given-name" value={f.name} onChange={set('name')} /></Field>
            <Field label="Email"><input className="field" type="email" required autoComplete="username" value={f.email} onChange={set('email')} /></Field>
            <Field label="Password" hint="At least 10 characters."><input className="field" type="password" required minLength={10} maxLength={72} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
            {error && <p role="alert" className="rounded-2xl bg-butter px-4 py-2">{error}</p>}
            <button className="btn btn-main w-full" disabled={busy || !ok}>{busy ? 'Setting things up…' : 'Join the club'}</button>
          </form>
        </Card>
      )}
    </>
  )
}
