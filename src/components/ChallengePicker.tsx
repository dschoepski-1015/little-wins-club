'use client'
import { useEffect, useState } from 'react'
import { useClub } from '@/lib/club'
import { addDays, CHALLENGE_TYPES, challengeHow, challengeName, CHALLENGES, day, type ChallengeDraft } from '@/lib/words'
import { Field, Sheet } from './ui'

/** Pick an idea or start from nothing; either way everything can be changed before it starts. */
export function ChallengePicker({ onClose }: { onClose: () => void }) {
  const { friend, call } = useClub()
  const [matches, setMatches] = useState<string[] | null>(null), [draft, setDraft] = useState<ChallengeDraft | null>(null)
  useEffect(() => { call<string[]>('challenge_matches').then(r => setMatches(r.data ?? [])) }, [call])
  const Idea = ({ c }: { c: ChallengeDraft }) => (
    <li><button onClick={() => setDraft(c)} className="w-full rounded-2xl border-2 border-line bg-white p-4 text-left hover:border-[#8f70d6]">
      <b className="font-hand text-lg">{challengeName(c)}</b><span className="block text-soft">{challengeHow(c)}</span></button></li>
  )
  if (draft) return <ChallengeForm start={draft} onBack={() => setDraft(null)} onClose={onClose} />
  return (
    <Sheet title="Start a challenge" onClose={onClose}>
      <h3 className="mb-2 font-bold">{friend ? 'Made from both your goals' : 'Made from your goals'}</h3>
      {matches && (matches.length
        ? <ul className="space-y-2">{matches.map(t => <Idea key={t} c={{ challenge_type: t, mode: 'goals', target: 100 }} />)}</ul>
        : <p className="text-soft">These appear once you’ve {friend ? 'both ' : ''}set a goal.</p>)}
      <h3 className="mb-2 mt-5 font-bold">Or something new</h3>
      <button className="btn btn-main mb-3 w-full" onClick={() => setDraft({ challenge_type: 'workouts', mode: 'together', target: 10 })}>Make our own</button>
      <ul className="space-y-2">{CHALLENGES.map(c => <Idea key={challengeName(c)} c={c} />)}</ul>
    </Sheet>
  )
}

function ChallengeForm({ start, onBack, onClose }: { start: ChallengeDraft; onBack: () => void; onClose: () => void }) {
  const { me, friend, call, refresh } = useClub()
  const goals = start.mode === 'goals'
  // On Friday and Saturday there's little of this week left, so suggest the next one.
  const [next, setNext] = useState(me.today >= addDays(me.week_start, 5)), [weeks, setWeeks] = useState(1)
  const [type, setType] = useState(start.challenge_type), [mode, setMode] = useState(start.mode), [target, setTarget] = useState(String(start.target))
  const [title, setTitle] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  const t = CHALLENGE_TYPES[type], draft = { challenge_type: type, mode, target: +target }
  const max = t?.days ? weeks * 7 * (mode === 'together' ? 2 : 1) : 2_000_000
  const ok = goals || (+target > 0 && +target <= max)
  const from = addDays(me.week_start, next ? 7 : 0), to = addDays(from, weeks * 7 - 1)
  const suggest = (k: string, m: ChallengeDraft['mode']) => { setType(k); setMode(m); setTarget(String(CHALLENGE_TYPES[k][m === 'together' ? 'together' : 'each'])) }
  const name = ok ? challengeName(draft) : 'Our challenge'
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!ok) return
    setBusy(true)
    const r = await call('start_challenge', { p: { ...draft, title: title.trim() || name, description: note, start: next ? 'next' : 'this', weeks } })
    if (r.failed) return setBusy(false)
    await refresh(); onClose()
  }
  return (
    <Sheet title={goals ? name : 'Make it yours'} onClose={onClose}>
      <form className="space-y-4" onSubmit={save}>
        {goals ? <p>{challengeHow(draft)} If a goal changes, the challenge follows it.</p> : <>
          <Field label="What are you counting?"><select className="field" value={type} onChange={e => suggest(e.target.value, mode)}>{Object.entries(CHALLENGE_TYPES).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</select></Field>
          <fieldset><legend className="mb-1 font-bold">How does it add up?</legend><div className="flex flex-wrap gap-2">
            <button type="button" className="chip" aria-pressed={mode === 'together'} onClick={() => suggest(type, 'together')}>One shared total</button>
            <button type="button" className="chip" aria-pressed={mode === 'each'} onClick={() => suggest(type, 'each')}>Same target each</button></div></fieldset>
          <Field label={`Target (${t.unit})`} hint={t.days ? `Up to ${max} for these dates.` : undefined}><input className="field" type="number" inputMode="numeric" min="1" step="1" max={max} required value={target} onChange={e => setTarget(e.target.value)} /></Field>
        </>}
        <fieldset><legend className="mb-1 font-bold">When does it start?</legend><div className="flex flex-wrap gap-2">
          <button type="button" className="chip" aria-pressed={!next} onClick={() => setNext(false)}>This week</button>
          <button type="button" className="chip" aria-pressed={next} onClick={() => setNext(true)}>Next week</button></div></fieldset>
        <Field label="How long?" hint={`${day(from)} to ${day(to)}`}><select className="field" value={weeks} onChange={e => setWeeks(+e.target.value)}>{[1, 2, 3, 4].map(n => <option key={n} value={n}>{n} {n === 1 ? 'week' : 'weeks'}</option>)}</select></Field>
        <Field label="Name (optional)"><input className="field" maxLength={60} value={title} placeholder={name} onChange={e => setTitle(e.target.value)} /></Field>
        <Field label="Note (optional)" hint="A prize, a dare, a pep talk. You both see it."><input className="field" maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></Field>
        <p className="text-sm text-soft">{friend ? `${friend.display_name} can join or skip.` : 'Your bestie can join once they’re here.'} Joining shares progress on the challenge, never {goals ? 'your targets or' : ''} what you logged.</p>
        <div className="flex gap-2"><button type="button" className="btn btn-quiet" onClick={onBack}>Back</button><button className="btn btn-main flex-1" disabled={busy || !ok}>{busy ? 'Starting…' : 'Start challenge'}</button></div>
      </form>
    </Sheet>
  )
}
