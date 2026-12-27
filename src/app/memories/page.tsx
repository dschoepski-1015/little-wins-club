'use client'
import { useEffect, useRef, useState } from 'react'
import { Art } from '@/components/Art'
import { Rings } from '@/components/Rings'
import { Card, Sheet } from '@/components/ui'
import { useClub, useRows } from '@/lib/club'
import { drawRecap, recapArt } from '@/lib/recapCard'
import { supabase } from '@/lib/supabase'
import type { Color } from '@/lib/types'
import { ACTIVITIES, addDays, day, minutes, num, plural, RECORDS, together } from '@/lib/words'

interface Week { week_start: string; completed_goals: number; total_goals: number; completion_percentage: number; workout_minutes: number; activity_sessions: number; active_days: number; average_steps: number | null; finalized_at: string | null }
interface Progress { id: string; goal_id: string; week_start: string; goal_name: string; goal_type: string; target_value: number; unit: string; frequency: string; days_target: number; ring_position: number | null; ring_color: Color; active: boolean; current_value: number; completion_percentage: number; recalculated_at: string | null }
interface Month { total_workout_minutes: number; total_sessions: number; average_steps: number | null; active_days: number; goal_completion_percentage: number | null; top_activity: string | null }
interface Recap { mine: Month | null; before: Month | null; records: string[]; shared: { minutes_together: number; days_together: number; challenges: number; checkins: number; loves: number; celebrations: number } | null }

export default function Memories() {
  const [tab, setTab] = useState<'months' | 'weeks'>('weeks')
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-extrabold">Memories</h1>
        <div role="tablist" className="flex gap-2"><button role="tab" aria-selected={tab === 'weeks'} className="chip" onClick={() => setTab('weeks')}>Weeks</button><button role="tab" aria-selected={tab === 'months'} className="chip" onClick={() => setTab('months')}>Monthly recap</button></div></div>
      {tab === 'weeks' ? <Weeks /> : <Months />}
      <Records />
    </div>
  )
}

const bloom = (p: number) => p >= 100 ? 'tulip' : p >= 50 ? 'daisy' : 'sprout'

function Weeks() {
  const { me } = useClub()
  const [count, setCount] = useState(8), [open, setOpen] = useState<Week | null>(null)
  const weeks = useRows<Week>(() => supabase.from('weekly_summaries').select('*').lte('week_start', me.week_start).order('week_start', { ascending: false }).limit(count + 1), [count])
  const from = weeks?.[Math.min(weeks.length, count) - 1]?.week_start
  const goals = useRows<Progress>(() => supabase.from('goal_progress').select('*').gte('week_start', from ?? me.week_start).order('ring_position', { nullsFirst: false }), [from])
  if (!weeks) return <Card><p className="text-soft">Turning the page…</p></Card>
  if (!weeks.length) return <Card className="text-center"><Art name="sprout" className="mx-auto size-20" move /><p className="mt-2">Your first week is just getting started. It’ll be saved here on Sunday.</p></Card>
  const list = weeks.slice(0, count)
  return (
    <>
      <Card tape="sage">
        <h2 className="mb-1 text-xl font-bold">Your garden</h2><p className="mb-4 text-soft">One plant for each week you’ve been here. They’re all growing.</p>
        <ol className="flex items-end gap-3 overflow-x-auto border-b-4 border-[#c9b08d] px-1">{[...list].reverse().map(w => (
          <li key={w.week_start} className="shrink-0 text-center"><span className="block text-sm font-bold">{w.total_goals ? `${w.completion_percentage}%` : ''}</span><Art name={bloom(w.completion_percentage)} className="mx-auto size-12" /><span className="block pb-1 text-xs text-soft">{day(w.week_start)}</span></li>))}</ol>
      </Card>
      <ul className="grid gap-4 md:grid-cols-2">
        {list.map(w => {
          const g = (goals ?? []).filter(x => x.week_start === w.week_start && x.active)
          const now = w.week_start === me.week_start
          return (
            <li key={w.week_start}><button onClick={() => setOpen(w)} className="card flex w-full items-center gap-4 text-left hover:border-[#8f70d6]">
              <Rings className="w-24 shrink-0" rings={g.filter(x => x.ring_position).sort((a, b) => a.ring_position! - b.ring_position!).map(x => ({ name: x.goal_name, color: x.ring_color, percentage: x.completion_percentage }))} />
              <span className="min-w-0"><b className="block font-hand text-lg">{now ? 'This week' : `${day(w.week_start)} to ${day(addDays(w.week_start, 6))}`}</b>
                <span className="block">{w.activity_sessions ? `${w.active_days} active ${w.active_days === 1 ? 'day' : 'days'}, ${minutes(w.workout_minutes)}` : 'A quiet one'}</span>
                {w.total_goals > 0 && <span className="block text-sm text-soft">{w.completed_goals} of {w.total_goals} goals met</span>}</span>
            </button></li>
          )
        })}
      </ul>
      {weeks.length > count && <button className="btn btn-quiet w-full" onClick={() => setCount(c => c + 12)}>Older weeks</button>}
      {open && <WeekSheet w={open} goals={(goals ?? []).filter(g => g.week_start === open.week_start)} onClose={() => setOpen(null)} />}
    </>
  )
}

function WeekSheet({ w, goals, onClose }: { w: Week; goals: Progress[]; onClose: () => void }) {
  const changes = useRows<{ goal_id: string; version: number; effective_date: string; is_midweek: boolean; config: { goal_name: string; target_value: number; unit: string; active: boolean; removed: boolean } }>(() =>
    supabase.from('goal_versions').select('goal_id,version,effective_date,is_midweek,config').in('goal_id', goals.map(g => g.goal_id)).order('version'), [w.week_start])
  return (
    <Sheet title={`${day(w.week_start)} to ${day(addDays(w.week_start, 6))}`} onClose={onClose}>
      <dl className="grid grid-cols-2 gap-2">{([['Active days', w.active_days], ['Sessions', w.activity_sessions], ['Movement', minutes(w.workout_minutes)], ['Average steps', w.average_steps ? num(w.average_steps) : 'None logged']] as const).map(([l, v]) => <div key={l} className="rounded-2xl bg-white p-3"><dt className="text-sm text-soft">{l}</dt><dd className="font-hand text-xl font-bold">{v}</dd></div>)}</dl>
      <ul className="mt-4 space-y-3">
        {goals.map(g => {
          const mid = changes?.filter(c => c.goal_id === g.goal_id && c.is_midweek) ?? [], first = changes?.find(c => c.goal_id === g.goal_id && c.version === 1)
          return (
            <li key={g.id} className="rounded-2xl bg-white p-3">
              <p className="flex justify-between gap-3 font-bold"><span>{g.goal_name}{!g.active && ' (set aside)'}</span><span className="tabular-nums">{Math.round(g.completion_percentage)}%</span></p>
              <p className="text-sm">{g.frequency === 'daily' ? `${num(g.current_value)} of ${g.days_target} days at ${num(g.target_value)} ${g.unit}` : `${num(g.current_value)} of ${num(g.target_value)} ${g.unit}`}</p>
              {mid.length > 0 && first && <p className="text-sm text-soft">Started as {num(first.config.target_value)} {first.config.unit}. {mid.map(m => `${m.config.removed ? 'Removed' : m.config.active ? `Changed to ${num(m.config.target_value)}` : 'Rested'} on ${day(m.effective_date, { weekday: 'long' })}`).join('. ')}.</p>}
              {g.recalculated_at && <p className="text-sm text-soft">Updated after the week ended, from a late entry.</p>}
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}

function Records() {
  const rows = useRows<{ record_type: string; record_value: number; achieved_at: string }>(() => supabase.from('personal_records').select('record_type,record_value,achieved_at'))
  const wins = useRows<{ id: string; label: string; created_at: string }>(() => supabase.auth.getUser().then(({ data }) => supabase.from('celebrations').select('id,label,created_at').eq('kind', 'milestone').eq('user_id', data.user?.id ?? '').order('created_at', { ascending: false }).limit(12)))
  if (!rows?.length) return null
  return (
    <div className="grid items-start gap-5 md:grid-cols-2">
      <Card tape="butter"><h2 className="mb-3 text-xl font-bold">Personal records</h2><ul className="space-y-2">{Object.entries(RECORDS).map(([k, r]) => { const x = rows.find(y => y.record_type === k); return x && <li key={k} className="flex items-baseline justify-between gap-3 rounded-2xl bg-white px-4 py-3"><span>{r.label}<span className="block text-sm text-soft">{k.endsWith('week') ? `week of ${day(x.achieved_at)}` : day(x.achieved_at)}</span></span><b className="text-right font-hand text-lg">{r.format(x.record_value)}</b></li> })}</ul></Card>
      {!!wins?.length && <Card tape="pink"><h2 className="mb-3 text-xl font-bold">Milestones</h2><ul className="space-y-2">{wins.map(w => <li key={w.id} className="flex items-center gap-3"><Art name="mushroom" className="size-9" /><span><b>{cap(w.label.replace('their', 'your'))}</b><span className="block text-sm text-soft">{new Date(w.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span></span></li>)}</ul></Card>}
    </div>
  )
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function Months() {
  const { me, friend, call, say, tick } = useClub()
  const [month, setMonth] = useState(me.today.slice(0, 7) + '-01'), [r, setR] = useState<Recap | null>(null), [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { let live = true; call<Recap>('month_recap', { p_month: month }).then(({ data }) => { if (live) setR(data) }); return () => { live = false } }, [month, call, tick])
  const move = (n: number) => { const d = new Date(month + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); setR(null); setMonth(d.toISOString().slice(0, 10)) }
  const name = day(month, { month: 'long', year: 'numeric' }), current = month.slice(0, 7) === me.today.slice(0, 7), art = recapArt(+month.slice(5, 7))
  const m = r?.mine, b = r?.before, s = r?.shared
  const better = m && b ? [
    m.total_workout_minutes > b.total_workout_minutes && b.total_workout_minutes > 0 && `${minutes(m.total_workout_minutes - b.total_workout_minutes)} more movement than the month before`,
    m.active_days > b.active_days && b.active_days > 0 && `${m.active_days - b.active_days} more active ${m.active_days - b.active_days === 1 ? 'day' : 'days'}`,
    m.average_steps && b.average_steps && m.average_steps > b.average_steps && `${num(m.average_steps - b.average_steps)} more steps on an average day`,
  ].filter((x): x is string => !!x) : []

  const save = async (kind: 'mine' | 'ours') => {
    setBusy(true)
    try {
      const blob = await drawRecap(kind === 'ours' ? {
        title: `Our ${day(month, { month: 'long' })}`, subtitle: `${me.display_name} & ${friend!.display_name}`, art, footer: 'I see you. I’m proud of you. Keep going.',
        stats: [[together(s!.minutes_together), 'minutes together'], [String(s!.days_together), `${plural(s!.days_together, 'day')} we both moved`], [String(s!.loves), plural(s!.loves, 'little love') + ' sent'], [String(s!.celebrations), plural(s!.celebrations, 'win') + ' celebrated'], [String(s!.checkins), plural(s!.checkins, 'daily hello')], [String(s!.challenges), plural(s!.challenges, 'challenge') + ' finished']],
      } : {
        title: `My ${day(month, { month: 'long' })}`, subtitle: me.display_name, art, footer: 'Every little win counts.',
        stats: [[minutes(m!.total_workout_minutes), 'of movement'], [String(m!.active_days), plural(m!.active_days, 'active day')], [String(m!.total_sessions), plural(m!.total_sessions, 'session')], m!.average_steps ? [num(m!.average_steps), 'steps a day'] : [String(r!.records.length), plural(r!.records.length, 'personal record')],
          ...(m!.top_activity ? [[ACTIVITIES[m!.top_activity].label, 'my most regular'] as [string, string]] : []), ...(m!.goal_completion_percentage !== null ? [[`${m!.goal_completion_percentage}%`, 'of my goals'] as [string, string]] : [])],
      }, box.current!)
      const file = new File([blob], `little-wins-${month.slice(0, 7)}-${kind}.png`, { type: 'image/png' })
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] })
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say('Saved to your downloads.') }
    } catch (e) { if ((e as Error).name !== 'AbortError') say('The picture didn’t work this time. Try again?') } finally { setBusy(false) }
  }
  const quiet = m && !m.total_sessions && !m.average_steps
  return (
    <div ref={box} className="space-y-5">
      <div className="flex items-center justify-center gap-3"><button className="btn btn-quiet size-11 !p-0" onClick={() => move(-1)} aria-label="Month before">‹</button><h2 className="min-w-44 text-center text-xl font-bold">{name}</h2><button className="btn btn-quiet size-11 !p-0" disabled={current} onClick={() => move(1)} aria-label="Next month">›</button></div>
      <div className="flex justify-center gap-4" aria-hidden>{art.map(a => <span key={a} data-art={a} ref={el => { el?.querySelector('svg')?.setAttribute('data-recap', '') }}><Art name={a} className="size-14" /></span>)}</div>
      {!r ? <p className="text-center text-soft">Gathering the good bits…</p> : (
        <div className="grid items-start gap-5 md:grid-cols-2">
          <Card tape="lavender">
            <h3 className="mb-3 text-xl font-bold">My month{current && ' so far'}</h3>
            {quiet ? <p>A quiet month in the journal. Whatever it looked like, you’re here now.</p> : <>
              <Stats rows={[['Movement', minutes(m!.total_workout_minutes)], ['Active days', String(m!.active_days)], ['Sessions', String(m!.total_sessions)], ['Average steps', m!.average_steps ? num(m!.average_steps) : 'None logged'], ['Of my weekly goals', m!.goal_completion_percentage === null ? 'Not yet' : `${m!.goal_completion_percentage}%`], ['Most regular', m!.top_activity ? ACTIVITIES[m!.top_activity].label : 'None yet']]} />
              {(better.length > 0 || r.records.length > 0) && <ul className="mt-3 space-y-1.5">{better.map(x => <li key={x} className="flex gap-2"><Art name="star" className="size-6" />{x}</li>)}{r.records.map(x => <li key={x} className="flex gap-2"><Art name="star" className="size-6" />New record: {RECORDS[x]?.label.toLowerCase()}</li>)}</ul>}
              <button className="btn btn-main mt-4 w-full" disabled={busy} onClick={() => save('mine')}>Save my recap card</button></>}
          </Card>
          <Card tape="pink">
            <h3 className="mb-3 text-xl font-bold">Our month{current && ' so far'}</h3>
            {!s ? <p>This fills up once your bestie joins.</p> : <>
              <Stats rows={[['Minutes together', together(s.minutes_together)], ['Days we both moved', String(s.days_together)], ['Little loves sent', String(s.loves)], ['Wins celebrated', String(s.celebrations)], ['Daily hellos', String(s.checkins)], ['Challenges finished', String(s.challenges)]]} />
              <p className="mt-3 text-sm text-soft">Minutes are rounded down, so nobody’s exact numbers show.</p>
              <button className="btn btn-main mt-4 w-full" disabled={busy} onClick={() => save('ours')}>Save our recap card</button></>}
          </Card>
        </div>
      )}
    </div>
  )
}
const Stats = ({ rows }: { rows: [string, string][] }) => <dl className="grid grid-cols-2 gap-2">{rows.map(([l, v]) => <div key={l} className="flex flex-col-reverse justify-end rounded-2xl bg-white p-3"><dt className="text-sm text-soft">{l}</dt><dd className="font-hand text-xl font-bold">{v}</dd></div>)}</dl>
