'use client'
import { useRef, useState } from 'react'
import { Art } from '@/components/Art'
import { Card, Field, Photo, Sheet, Toggle, uploadImage } from '@/components/ui'
import { useClub, useRows } from '@/lib/club'
import { supabase } from '@/lib/supabase'
import type { Activity, Celebration } from '@/lib/types'
import { ACTIVITIES, addDays, day, minutes, num } from '@/lib/words'

type Joy = Pick<Celebration, 'id' | 'kind' | 'milestone' | 'label' | 'ring_color'>[]
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)

export default function CheckIn() {
  const [version, setVersion] = useState(0) // a fresh form, with a fresh id, after each save
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <Card tape="sage"><h1 className="text-2xl font-extrabold">What did you do?</h1><p className="mb-4 text-soft">Big or small, it goes in the journal.</p><ActivityForm key={version} onDone={() => setVersion(v => v + 1)} /></Card>
      <div className="space-y-5"><StepsCard /><History /></div>
    </div>
  )
}

function ActivityForm({ activity: a, onDone }: { activity?: Activity; onDone: () => void }) {
  const { me, call, refresh, celebrate, say } = useClub()
  const id = useRef(a?.id ?? crypto.randomUUID())
  const [type, setType] = useState(a?.activity_type ?? ''), [when, setWhen] = useState(() => local(a ? new Date(a.activity_date) : new Date()))
  const [mins, setMins] = useState(a?.duration_minutes?.toString() ?? '30'), [steps, setSteps] = useState(a?.steps?.toString() ?? ''), [sessions, setSessions] = useState(a?.session_count ?? 1)
  const [gym, setGym] = useState(a?.at_gym ?? false), [notes, setNotes] = useState(a?.notes ?? ''), [photo, setPhoto] = useState<string | null>(a?.photo_url ?? null), [file, setFile] = useState<File | null>(null)
  const [more, setMore] = useState(!!a), [busy, setBusy] = useState(false)
  const [twin, setTwin] = useState<{ activity_type: string; activity_date: string; duration_minutes: number | null; source: string } | null>(null)

  const save = async (confirmed: boolean) => {
    setBusy(true); setTwin(null)
    try {
      let path = photo
      if (file) { path = await uploadImage(file, 'activity', me.id); setPhoto(path); setFile(null) }
      const { data, failed } = await call<{ status: string; celebrations: Joy; other: typeof twin }>('save_activity', { p: {
        id: id.current, is_new: !a, activity_type: type, activity_date: new Date(when).toISOString(), duration_minutes: mins === '' ? null : +mins, steps: steps === '' ? null : Math.round(+steps),
        session_count: sessions, at_gym: gym, notes, photo_url: path, confirmed } })
      if (failed) return
      if (data!.status === 'possible_duplicate') { setTwin(data!.other); return }
      if (a?.photo_url && a.photo_url !== path) supabase.storage.from('club').remove([a.photo_url])
      if (data!.celebrations.length) celebrate(data!.celebrations); else say(a ? 'Updated.' : 'In the journal.')
      await refresh(); onDone()
    } catch (e) { say((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); save(!!a) }}>
      <fieldset><legend className="sr-only">Kind of movement</legend><div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {Object.entries(ACTIVITIES).filter(([k]) => k !== 'daily_total').map(([k, v]) => (
          <button type="button" key={k} aria-pressed={type === k} onClick={() => { setType(k); if (k === 'strength' && !a) setGym(true) }} className={`rounded-2xl border-2 bg-white px-1 py-2 text-sm font-bold ${type === k ? 'border-ink !bg-lavender' : 'border-line'}`}><span aria-hidden className="block text-2xl">{v.emoji}</span>{v.label}</button>
        ))}</div></fieldset>
      <fieldset><legend className="mb-1 font-bold">For how long?</legend><div className="flex flex-wrap items-center gap-2">
        {[15, 30, 45, 60].map(n => <button type="button" key={n} className="chip" aria-pressed={+mins === n} onClick={() => setMins(String(n))}>{n}</button>)}
        <input className="field !w-20" type="number" inputMode="numeric" min="0" max="1440" value={mins} onChange={e => setMins(e.target.value)} aria-label="Minutes" /><span>min</span></div></fieldset>
      <Field label="When?"><input className="field" type="datetime-local" required max={local(new Date(Date.now() + 36e5))} value={when} onChange={e => setWhen(e.target.value)} /></Field>
      <Toggle label="At the gym" hint="Counts toward gym session goals." checked={gym} onChange={setGym} />
      {!more && <button type="button" className="font-bold underline underline-offset-4" onClick={() => setMore(true)}>Add steps, a note or a photo</button>}
      {more && <>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Steps"><input className="field" type="number" inputMode="numeric" min="0" max="200000" value={steps} onChange={e => setSteps(e.target.value)} /></Field>
          <Field label="Sessions"><select className="field" value={sessions} onChange={e => setSessions(+e.target.value)}>{[1, 2, 3, 4, 5].map(n => <option key={n}>{n}</option>)}</select></Field>
        </div>
        <Field label="Note" hint="Private unless you share it."><textarea className="field" rows={3} maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
        {photo && !file && <div className="flex items-center gap-3"><Photo path={photo} alt="Your photo" className="size-20 rounded-2xl object-cover" /><button type="button" className="btn btn-quiet" onClick={() => setPhoto(null)}>Remove photo</button></div>}
        <Field label={photo ? 'Swap the photo' : 'Photo'} hint="Private unless you share it. Location details are removed."><input className="field" type="file" accept="image/*" onChange={e => setFile(e.target.files?.[0] ?? null)} /></Field>
      </>}
      {twin ? (
        <div className="rounded-2xl bg-butter p-4" role="alert">
          <p className="font-bold">Is this the same one?</p>
          <p>You already have {ACTIVITIES[twin.activity_type].label.toLowerCase()}{twin.duration_minutes ? ` for ${minutes(twin.duration_minutes)}` : ''} at {new Date(twin.activity_date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}{twin.source === 'apple_health' ? ' from Apple Health' : ''}.</p>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn btn-main" onClick={onDone}>Same one, skip it</button><button type="button" className="btn btn-quiet" disabled={busy} onClick={() => save(true)}>It’s different, save it</button></div>
        </div>
      ) : <button className="btn btn-main w-full" disabled={!type || busy}>{busy ? 'Saving…' : a ? 'Save changes' : type ? 'Add this little win' : 'Pick a kind of movement'}</button>}
    </form>
  )
}

function StepsCard() {
  const { me, call, refresh, celebrate, say } = useClub()
  const [steps, setSteps] = useState(''), [date, setDate] = useState(me.today), [busy, setBusy] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    const { data, failed } = await call<Joy>('save_daily_steps', { p_date: date, p_steps: Math.round(+steps) })
    if (!failed) { if (data?.length) celebrate(data); else say('Steps saved.'); setSteps(''); await refresh() }
    setBusy(false)
  }
  return (
    <Card tape="peach">
      <h2 className="text-xl font-bold">Steps for the day</h2><p className="mb-3 text-soft">Type the total from your phone or watch. A new total replaces the old one.</p>
      <form onSubmit={save} className="flex flex-wrap gap-2">
        <input className="field min-w-0 flex-1 basis-28" type="number" inputMode="numeric" min="0" max="200000" required placeholder="Steps" aria-label="Steps" value={steps} onChange={e => setSteps(e.target.value)} />
        <input className="field !w-auto" type="date" required aria-label="Day" max={me.today} min={addDays(me.today, -366)} value={date} onChange={e => setDate(e.target.value)} />
        <button className="btn btn-main flex-1" disabled={busy || steps === ''}>Save</button>
      </form>
    </Card>
  )
}

function History() {
  const { call, refresh, say, friend, celebrate } = useClub()
  const [count, setCount] = useState(15), [open, setOpen] = useState<Activity | null>(null), [mode, setMode] = useState<'view' | 'edit' | 'share' | 'delete'>('view'), [busy, setBusy] = useState(false)
  const rows = useRows<Activity>(() => supabase.from('activity_logs').select('*').order('local_date', { ascending: false }).order('activity_date', { ascending: false }).limit(count + 1), [count])
  const close = () => { setOpen(null); setMode('view') }
  const act = async (fn: string, args: Record<string, unknown>, done: string) => {
    setBusy(true); const r = await call(fn, args); setBusy(false)
    if (r.failed) return
    if (fn === 'delete_activity' && typeof r.data === 'string') supabase.storage.from('club').remove([r.data])
    celebrate([]); say(done); close(); await refresh()
  }
  return (
    <Card>
      <h2 className="mb-1 text-xl font-bold">Your journal</h2><p className="mb-3 text-soft">Only you can see this list.</p>
      {rows?.length === 0 && <div className="flex items-center gap-3 py-3"><Art name="tea" className="size-14" /><p>Your first little win will show up here.</p></div>}
      <ul className="divide-y divide-line">
        {rows?.slice(0, count).map(a => (
          <li key={a.id}><button className="flex w-full items-center gap-3 py-2.5 text-left" onClick={() => setOpen(a)}>
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-lavender text-xl">{ACTIVITIES[a.activity_type].emoji}</span>
            <span className="min-w-0 flex-1"><b className="block">{ACTIVITIES[a.activity_type].label}</b><span className="block text-sm text-soft">{summary(a)}</span>
              {!a.counts && <span className="mt-0.5 inline-block rounded-full bg-butter px-2 text-sm font-bold">{a.duplicate_of ? 'Looks like a double, so not counted' : 'Not counted'}</span>}</span>
            {a.shared_with_friend && <span className="rounded-full bg-pink px-2 text-sm font-bold">Shared</span>}<span aria-hidden className="text-soft">›</span>
          </button></li>
        ))}
      </ul>
      {rows && rows.length > count && <button className="btn btn-quiet mt-3 w-full" onClick={() => setCount(c => c + 30)}>Show more</button>}
      {open && (
        <Sheet title={mode === 'edit' ? 'Change this check-in' : mode === 'share' ? `Share with ${friend?.display_name}` : mode === 'delete' ? 'Delete this check-in?' : ACTIVITIES[open.activity_type].label} onClose={close}>
          {mode === 'view' && <>
            <p>{summary(open)}{open.source === 'apple_health' && ' · from Apple Health'}</p>
            {open.notes && <p className="mt-3 whitespace-pre-wrap rounded-2xl bg-white p-3 [overflow-wrap:anywhere]">{open.notes}</p>}
            {open.photo_url && <Photo path={open.photo_url} alt="Your workout photo" className="mt-3 max-h-80 min-h-32 w-full rounded-2xl object-contain" />}
            <div className="mt-4 flex flex-wrap gap-2">
              {open.source === 'manual' && open.activity_type !== 'daily_total' && <button className="btn btn-main" onClick={() => setMode('edit')}>Edit</button>}
              {!open.counts && <button className="btn btn-main" disabled={busy} onClick={() => act('count_activity', { p_id: open.id, p_counts: true }, 'Counted.')}>Count it anyway</button>}
              {open.counts && open.source === 'apple_health' && open.activity_type !== 'daily_total' && <button className="btn btn-quiet" disabled={busy} onClick={() => act('count_activity', { p_id: open.id, p_counts: false }, 'It won’t count toward your goals.')}>Don’t count this</button>}
              {friend && open.source === 'manual' && open.activity_type !== 'daily_total' && (open.shared_with_friend
                ? <button className="btn btn-quiet" disabled={busy} onClick={() => act('share_activity', { p_id: open.id, p_share: false, p_notes: false, p_photo: false }, 'Private again.')}>Stop sharing</button>
                : <button className="btn btn-quiet" onClick={() => setMode('share')}>Share…</button>)}
              <button className="btn btn-quiet" onClick={() => setMode('delete')}>Delete</button>
            </div></>}
          {mode === 'edit' && <ActivityForm activity={open} onDone={close} />}
          {mode === 'share' && <ShareForm a={open} busy={busy} onShare={(n, p) => act('share_activity', { p_id: open.id, p_share: true, p_notes: n, p_photo: p }, `Shared with ${friend?.display_name}.`)} />}
          {mode === 'delete' && <><p>It will come off your rings too. This can’t be undone.</p><div className="mt-4 flex gap-2"><button className="btn btn-main" disabled={busy} onClick={() => act('delete_activity', { p_id: open.id }, 'Deleted.')}>Delete it</button><button className="btn btn-quiet" onClick={() => setMode('view')}>Keep it</button></div></>}
        </Sheet>
      )}
    </Card>
  )
}
const summary = (a: Activity) => [day(a.local_date, { weekday: 'short', month: 'short', day: 'numeric' }), a.duration_minutes ? minutes(a.duration_minutes) : null, a.steps ? `${num(a.steps)} steps` : null, a.session_count > 1 ? `${a.session_count} sessions` : null, a.at_gym ? 'gym' : null].filter(Boolean).join(' · ')

function ShareForm({ a, busy, onShare }: { a: Activity; busy: boolean; onShare: (notes: boolean, photo: boolean) => void }) {
  const [n, setN] = useState(false), [p, setP] = useState(false)
  return (
    <div>
      <p>This shares the kind of movement, the date and time, and how long or how many steps.</p>
      {a.notes && <Toggle label="Include my note" checked={n} onChange={setN} />}{a.photo_url && <Toggle label="Include my photo" checked={p} onChange={setP} />}
      <button className="btn btn-main mt-4 w-full" disabled={busy} onClick={() => onShare(n, p)}>Share it</button>
    </div>
  )
}
