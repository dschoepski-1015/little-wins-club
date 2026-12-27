'use client'
import { useEffect, useState } from 'react'
import { Art, ART_NAMES, artLabel } from '@/components/Art'
import { RecoveryCode } from '@/components/RecoveryCode'
import { Avatar, Card, Field, Toggle, uploadImage } from '@/components/ui'
import { useClub, useRows } from '@/lib/club'
import { supabase } from '@/lib/supabase'
import type { Preferences } from '@/lib/types'
import { ago } from '@/lib/words'

export default function Settings() {
  const { friend } = useClub()
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView() }, [])
  return (
    <div className="space-y-5"><h1 className="text-2xl font-extrabold">Profile and settings</h1>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="space-y-5"><Profile />{!friend && <Invite />}<Account /></div>
        <div className="space-y-5"><Notify /><Health /></div>
      </div>
    </div>
  )
}

function useSave() {
  const { me, refresh, say } = useClub()
  return async (patch: Record<string, unknown>, msg?: string) => {
    const { error } = await supabase.from('profiles').update(patch).eq('id', me.id)
    if (error) say('That didn’t save. Try again?'); else { if (msg) say(msg); await refresh() }
  }
}

function Profile() {
  const { me, say } = useClub(), save = useSave()
  const [name, setName] = useState(me.display_name), [busy, setBusy] = useState(false)
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone
  const zones = [...new Set([me.timezone, device, ...Intl.supportedValuesOf('timeZone')])]
  const photo = async (f?: File) => {
    if (!f) return
    setBusy(true)
    try { const old = me.avatar_url; await save({ avatar_url: await uploadImage(f, 'avatar', me.id, 400) }, 'Looking lovely.'); if (!old.startsWith('art:')) supabase.storage.from('club').remove([old]) } catch (e) { say((e as Error).message) }
    setBusy(false)
  }
  return (
    <Card tape="lavender"><h2 className="mb-3 text-xl font-bold">You</h2>
      <div className="mb-4 flex items-center gap-4"><Avatar value={me.avatar_url} name={me.display_name} className="size-20" />
        <form className="flex flex-1 items-end gap-2" onSubmit={e => { e.preventDefault(); save({ display_name: name.trim() }, 'Saved.') }}><Field label="Name"><input className="field" maxLength={40} required value={name} onChange={e => setName(e.target.value)} /></Field><button className="btn btn-main" disabled={!name.trim() || name.trim() === me.display_name}>Save</button></form></div>
      <p className="mb-1 font-bold">Pick a friend to be your face</p>
      <div className="mb-4 flex flex-wrap gap-1.5">{ART_NAMES.map(n => <button key={n} aria-label={artLabel(n)} aria-pressed={me.avatar_url === `art:${n}`} onClick={() => save({ avatar_url: `art:${n}` })} className="rounded-full border-2 border-transparent bg-white p-1.5 aria-pressed:border-ink"><Art name={n} className="size-9" /></button>)}</div>
      <Field label="Or use a photo"><input className="field" type="file" accept="image/*" disabled={busy} onChange={e => photo(e.target.files?.[0])} /></Field>
      <div className="mt-4"><Field label="Time zone" hint="Your week starts on Sunday at midnight here. Past entries keep the day they were logged on."><select className="field" value={me.timezone} onChange={e => save({ timezone: e.target.value }, 'Time zone changed.')}>{zones.map(z => <option key={z}>{z}</option>)}</select></Field>
        {device !== me.timezone && <button className="btn btn-quiet mt-2" onClick={() => save({ timezone: device }, 'Time zone changed.')}>Use this device’s: {device}</button>}</div>
    </Card>
  )
}

function Invite() {
  const { call, say } = useClub()
  const [link, setLink] = useState('')
  const make = async () => { const { data } = await call<string>('create_invite'); if (data) setLink(`${location.origin}/join#${data}`) }
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: 'The Little Wins Club', text: 'I saved you a seat in our little club!', url: link }); else { await navigator.clipboard.writeText(link); say('Copied. Send it to your bestie.') } } catch { /* they closed the share panel */ }
  }
  return (
    <Card id="invite" tape="pink"><h2 className="text-xl font-bold">Invite your bestie</h2><p className="mb-3">Make a private link and send it to them. It works once and lasts 7 days.</p>
      {link ? <><p className="mb-3 select-all break-all rounded-2xl bg-white p-3">{link}</p><div className="flex flex-wrap gap-2"><button className="btn btn-main" onClick={share}>Share the link</button><button className="btn btn-quiet" onClick={make}>Make a new one</button></div></> : <button className="btn btn-main" onClick={make}>Make an invitation</button>}
    </Card>
  )
}

const REMIND: Record<string, [string, string]> = {
  daily_checkin: ['Daily movement check-in', 'Skipped on days you’ve already logged something.'], sunday_goals: ['Sunday goal setting', 'A nudge to look over the new week.'],
  saturday_wrapup: ['Saturday wrap-up', 'A look back at your week.'], monthly_recap: ['Monthly recap', 'On the first of the month.'],
}
const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

function Notify() {
  const { me, call, say, refresh } = useClub(), save = useSave()
  const p = me.preferences
  const set = (x: Partial<Preferences>) => save({ notification_preferences: { ...p, ...x } })
  const reminders = useRows<{ id: string; reminder_type: string; scheduled_time: string; enabled: boolean }>(() => supabase.from('reminders').select('id,reminder_type,scheduled_time,enabled'))
  const [state, setState] = useState<'checking' | 'unsupported' | 'off' | 'on' | 'blocked'>('checking'), [busy, setBusy] = useState(false), [apple, setApple] = useState(false)
  useEffect(() => {
    setApple(/iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches)
    if (!('PushManager' in window) || !('serviceWorker' in navigator)) return setState('unsupported')
    if (Notification.permission === 'denied') return setState('blocked')
    navigator.serviceWorker.getRegistration().then(r => r?.pushManager.getSubscription()).then(s => setState(s ? 'on' : 'off'))
  }, [])
  const on = async () => {
    setBusy(true)
    try {
      if (await Notification.requestPermission() !== 'granted') { setState('blocked'); return }
      const { data: key } = await supabase.rpc('push_public_key')
      if (!key) { say('Notifications aren’t set up on the server yet.'); return }
      const reg = await navigator.serviceWorker.ready
      const s = (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) })).toJSON()
      if ((await call('save_push_subscription', { p_endpoint: s.endpoint, p_p256dh: s.keys!.p256dh, p_auth: s.keys!.auth })).failed) return
      setState('on'); await call('test_push'); say('On. A hello is on its way to this device.')
    } catch { say('This device wouldn’t turn them on. Everything still shows up inside the app.') } finally { setBusy(false) }
  }
  const off = async () => {
    const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
    if (s) { await supabase.from('push_subscriptions').delete().eq('endpoint', s.endpoint); await s.unsubscribe() }
    setState('off'); say('Off for this device.')
  }
  const remind = async (id: string, patch: Record<string, unknown>) => { const { error } = await supabase.from('reminders').update(patch).eq('id', id); if (error) say('That didn’t save. Try again?'); refresh() }
  return (
    <Card tape="butter"><h2 className="mb-2 text-xl font-bold">Notifications</h2>
      <div className="mb-3 rounded-2xl bg-white p-4">
        {state === 'on' ? <><p className="font-bold">On for this device</p><div className="mt-2 flex gap-2"><button className="btn btn-quiet" onClick={() => call('test_push').then(r => !r.failed && say('Sent. It can take a few seconds.'))}>Send a test</button><button className="btn btn-quiet" onClick={off}>Turn off</button></div></>
          : apple ? <p><b>On iPhone, add the club to your Home Screen first.</b> In Safari, tap Share, then Add to Home Screen. Open it from there and come back to this page.</p>
          : state === 'blocked' ? <p>Notifications are blocked for this site. You can allow them in your browser’s settings.</p>
          : state === 'unsupported' ? <p>This browser can’t show notifications. Everything still shows up inside the app.</p>
          : <><p className="mb-2">Get a little ping when your bestie sends some love.</p><button className="btn btn-main" disabled={busy || state === 'checking'} onClick={on}>Turn on for this device</button></>}
      </div>
      <Toggle label="Messages and boosts" checked={p.boosts} onChange={v => set({ boosts: v })} /><Toggle label="Nudges" hint="At most three a day from your bestie." checked={p.nudges} onChange={v => set({ nudges: v })} />
      <Toggle label="Little win celebrations" checked={p.celebrations} onChange={v => set({ celebrations: v })} /><Toggle label="Challenges" checked={p.challenges} onChange={v => set({ challenges: v })} />
      <div className="grid grid-cols-2 gap-3 py-2"><Field label="Quiet from"><input type="time" className="field" value={p.quiet_start} onChange={e => e.target.value && set({ quiet_start: e.target.value })} /></Field><Field label="Until"><input type="time" className="field" value={p.quiet_end} onChange={e => e.target.value && set({ quiet_end: e.target.value })} /></Field></div>
      <h3 className="mt-3 font-bold">Reminders</h3>
      {Object.entries(REMIND).map(([k, [l, h]]) => { const r = reminders?.find(x => x.reminder_type === k); return r && <div key={k}><Toggle label={l} hint={h} checked={r.enabled} onChange={v => remind(r.id, { enabled: v })} />{r.enabled && <input type="time" className="field !w-auto" aria-label={`Time for ${l}`} value={r.scheduled_time.slice(0, 5)} onChange={e => e.target.value && remind(r.id, { scheduled_time: e.target.value })} />}</div> })}
      <h3 className="mt-4 font-bold">Celebrations on this account</h3>
      <Toggle label="Confetti" checked={p.confetti} onChange={v => set({ confetti: v })} /><Toggle label="Soft chime" checked={p.sound} onChange={v => set({ sound: v })} /><Toggle label="Gentle buzz" hint="On phones that allow it. iPhones don’t." checked={p.haptics} onChange={v => set({ haptics: v })} />
    </Card>
  )
}

interface Connection { enabled: boolean; allow_steps: boolean; allow_workouts: boolean; allow_distance: boolean; allow_exercise_minutes: boolean; token_created_at: string | null; last_sync_at: string | null }
function Copy({ label, text, secret }: { label: string; text: string; secret?: boolean }) {
  const { say } = useClub()
  const [stuck, setStuck] = useState(false)
  // If the browser refuses to copy, show the text so it can be selected by hand.
  const copy = async () => { try { await navigator.clipboard.writeText(text); say('Copied. Now paste it in Shortcuts.') } catch { setStuck(true) } }
  return <span className="my-1 block"><button className="btn btn-main" onClick={copy}>{label}</button>
    {(!secret || stuck) && <span className="mt-1 block select-all break-all font-mono text-sm">{text}</span>}</span>
}

function Health() {
  const { me, call, say, refresh } = useClub()
  const [key, setKey] = useState(''), [guide, setGuide] = useState(false), [leaving, setLeaving] = useState(false)
  const rows = useRows<Connection>(() => supabase.from('health_connections').select('enabled,allow_steps,allow_workouts,allow_distance,allow_exercise_minutes,token_created_at,last_sync_at'))
  const syncs = useRows<{ id: string; synced_at: string; status: string; added: number; updated: number; unchanged: number; duplicates: number; skipped: number; message: string }>(() => supabase.from('sync_history').select('*').order('synced_at', { ascending: false }).limit(8))
  const c = rows?.[0]
  if (!c) return null
  const set = async (patch: Partial<Connection>) => { const { error } = await supabase.from('health_connections').update(patch).eq('user_id', me.id); if (error) say('That didn’t save. Try again?'); refresh() }
  const make = async () => { const { data } = await call<string>('new_health_key'); if (data) { setKey(data); setGuide(true); refresh() } }
  const leave = async (del: boolean) => { if (!(await call('disconnect_health', { p_delete_data: del })).failed) { setKey(''); setLeaving(false); say('Disconnected.'); refresh() } }
  return (
    <Card tape="sage" id="health"><h2 className="text-xl font-bold">Apple Health</h2>
      <p className="mt-1">Websites can’t read Apple Health directly. The Shortcuts app on your iPhone can, and it can send your steps here. Your bestie never sees these records, only your ring percentages.</p>
      {!c.token_created_at ? <button className="btn btn-main mt-3" onClick={make}>Set up with Shortcuts</button> : <>
        <p className="mt-3 font-bold">{c.last_sync_at ? `Last sync ${ago(c.last_sync_at)}` : 'Waiting for the first sync'}</p>
        <Toggle label="Accept imports" checked={c.enabled} onChange={v => set({ enabled: v })} />
        <Toggle label="Steps" checked={c.allow_steps} onChange={v => set({ allow_steps: v })} /><Toggle label="Workouts" checked={c.allow_workouts} onChange={v => set({ allow_workouts: v })} />
        <Toggle label="Distance" checked={c.allow_distance} onChange={v => set({ allow_distance: v })} /><Toggle label="Exercise minutes" checked={c.allow_exercise_minutes} onChange={v => set({ allow_exercise_minutes: v })} />
        <div className="mt-2 flex flex-wrap gap-2"><button className="btn btn-quiet" onClick={() => setGuide(g => !g)}>{guide ? 'Hide the steps' : 'Show the steps'}</button><button className="btn btn-quiet" onClick={make}>New key</button><button className="btn btn-quiet" onClick={() => setLeaving(true)}>Disconnect</button></div>
      </>}
      {leaving && <div className="mt-3 rounded-2xl bg-butter p-4"><p className="font-bold">What about the entries already here?</p><div className="mt-2 flex flex-wrap gap-2"><button className="btn btn-main" onClick={() => leave(false)}>Keep them</button><button className="btn btn-quiet" onClick={() => leave(true)}>Delete them too</button></div></div>}
      {guide && (
        <div className="mt-4 rounded-2xl bg-white p-4">
          <p className="mb-2">Use the copy buttons and paste, so there’s nothing long to type.</p>
          <ol className="ml-5 list-decimal space-y-4">
            <li>In the <b>Shortcuts</b> app, tap +. Add <b>Find Health Samples</b>. Choose <b>Steps</b>, where <b>Start Date</b> is today, and set <b>Group By</b> to <b>Day</b>.</li>
            <li>Add <b>Calculate Statistics</b>. It should read “Calculate the <b>Sum</b> of Health Samples”. If the first blue word isn’t Sum, tap it and choose Sum.</li>
            <li>Add <b>Get Contents of URL</b>. Paste this over the blue URL.<Copy label="Copy web address" text={`${location.origin}/api/health/import`} /></li>
            <li>Tap the small arrow beside the address. Set <b>Method</b> to <b>POST</b>.</li>
            <li>Open <b>Headers</b> and tap <b>Add new header</b>. You need just this one.
              <div className="mt-2">Paste this in the left box, <b>Key</b>:<Copy label="Copy header name" text="Authorization" /></div>
              <div className="mt-2">{key ? <>Paste this in the right box, <b>Text</b>, over anything already there:<Copy label="Copy header value" text={`Bearer ${key}`} secret /><span className="text-sm text-soft">This holds your private key. Copy it before you leave this page, and keep it out of screenshots.</span></>
                : <>The right box, <b>Text</b>, needs your private key. A key is only available right after it’s made, so make a fresh one. Any older key stops working.<br /><button className="btn btn-main mt-1" onClick={make}>Make a new key</button></>}</div></li>
            <li>Set <b>Request Body</b> to <b>JSON</b>. Add a <b>Number</b> field named <b>steps</b>, and choose the blue <b>Sum</b> as its value.</li>
            <li>Tap play and allow what it asks. This page should then say “Last sync” with a time.</li>
            <li>Under <b>Automation</b>, run it once a day, late in the evening. Steps after that aren’t sent.</li>
          </ol>
          <details className="mt-4"><summary className="cursor-pointer font-bold">Something not right?</summary>
            <ul className="ml-5 mt-2 list-disc space-y-2">
              <li><b>The network connection was lost:</b> check Headers. If the web address is in there, delete that line. Only Authorization belongs in Headers.</li>
              <li><b>Too many Health items:</b> open Settings, then Apps, Shortcuts, Advanced, and turn on <b>Allow Sharing Large Amounts of Data</b>.</li>
              <li><b>The number is too high:</b> your iPhone and Apple Watch are both being counted. In the first step, add a filter where Source is your watch.</li>
              <li><b>It fails while your phone is locked:</b> open Shortcuts and run it yourself.</li>
            </ul></details>
        </div>
      )}
      {!!syncs?.length && <><h3 className="mb-1 mt-4 font-bold">Sync history</h3><ul className="divide-y divide-line text-sm">{syncs.map(s => <li key={s.id} className="py-2"><b>{ago(s.synced_at)}</b>: {s.status === 'failed' ? s.message : [s.added && `${s.added} added`, s.updated && `${s.updated} updated`, s.unchanged && `${s.unchanged} already here`, s.duplicates && `${s.duplicates} set aside as doubles`, s.skipped && `${s.skipped} skipped`].filter(Boolean).join(', ') || 'nothing new'}{s.status === 'partial' && `. ${s.message}`}</li>)}</ul></>}
    </Card>
  )
}

function Account() {
  const { session, say } = useClub()
  const [password, setPassword] = useState(''), [now, setNow] = useState('')
  const change = async (e: React.FormEvent) => {
    e.preventDefault()
    const { error: wrong } = await supabase.auth.signInWithPassword({ email: session!.user.email!, password: now })
    if (wrong) return say('That isn’t your current password.')
    const { error } = await supabase.auth.updateUser({ password })
    if (error) say(error.message.includes('different') ? 'Pick a password you haven’t been using.' : 'That password wasn’t accepted. Try a longer one.'); else { setPassword(''); setNow(''); say('Password changed.') }
  }
  return (
    <Card tape="peach"><h2 className="mb-1 text-xl font-bold">Your account</h2><p className="mb-4 text-soft [overflow-wrap:anywhere]">{session?.user.email}</p>
      <form onSubmit={change} className="space-y-3"><Field label="Current password"><input className="field" type="password" required autoComplete="current-password" value={now} onChange={e => setNow(e.target.value)} /></Field><Field label="New password" hint="At least 10 characters."><input className="field" type="password" required minLength={10} maxLength={72} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></Field><button className="btn btn-quiet">Change password</button></form>
      <h3 className="mt-5 font-bold">Recovery code</h3><p className="mb-1 text-sm text-soft">Gets you back in if you forget your password. A new code replaces the old one.</p><RecoveryCode />
      <button className="btn btn-main mt-6 w-full" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Sign out</button>
    </Card>
  )
}
