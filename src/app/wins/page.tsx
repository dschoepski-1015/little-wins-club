'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Art } from '@/components/Art'
import { GoalEditor } from '@/components/GoalEditor'
import { Bar, Rings } from '@/components/Rings'
import { Card } from '@/components/ui'
import { useClub } from '@/lib/club'
import type { Celebration, Goal, GoalDraft } from '@/lib/types'
import { addDays, COLORS, day, num } from '@/lib/words'

const blank = (ring: number | null): GoalDraft => ({ goal_name: '', goal_type: 'workout_minutes', target_value: 120, unit: 'minutes', frequency: 'weekly', days_target: 5,
  ring_position: ring, ring_color: (['lavender', 'peach', 'sage'] as const)[(ring ?? 1) - 1], description: '', active: true })

export default function Wins() {
  const { me, call, refresh, say } = useClub()
  const [edit, setEdit] = useState<GoalDraft | null>(null)
  const rings = me.goals.filter(g => g.ring_position).sort((a, b) => a.ring_position! - b.ring_position!)
  const others = me.goals.filter(g => !g.ring_position && g.active)
  const resting = me.goals.filter(g => !g.active)
  const free = [1, 2, 3].find(n => !rings.some(r => r.ring_position === n)) ?? null
  const sunday = me.today === me.week_start

  const save = async (next: GoalDraft | null, old: GoalDraft) => {
    let list: GoalDraft[] = me.goals.filter(g => g.id !== old.id)
    if (next) {
      // taking a ring that is in use trades places with the goal that had it
      const from = me.goals.find(g => g.id === old.id)?.ring_position ?? null
      list = list.map(g => next.ring_position && g.ring_position === next.ring_position ? { ...g, ring_position: from } : g)
      list.push(next)
    }
    list.sort((a, b) => (a.ring_position ?? 9) - (b.ring_position ?? 9))
    const { failed } = await call('save_goals', { p_goals: list })
    if (failed) return false
    say(next ? 'Saved. Go you.' : 'Removed. Its progress stays in your memories.')
    await refresh()
    return true
  }

  return (
    <div className="space-y-5">
      <Card tape="lavender">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-2xl font-extrabold">My wins</h1><p className="text-soft">{sunday ? 'It’s Sunday: a fresh week, and a good time to look over your goals.' : `This week ends ${day(addDays(me.week_start, 6), { weekday: 'long', month: 'short', day: 'numeric' })}.`}</p></div>
          {me.goals.length > 0 && <Link href="/check-in" className="btn btn-main">Check in</Link>}
        </div>
        {me.goals.length === 0 ? (
          <div className="py-6 text-center">
            <Rings rings={[]} className="mx-auto w-44"><Art name="sprout" className="size-10" /></Rings>
            <p className="mx-auto my-4 max-w-sm">Your three rings can be anything you’d like to do more of. Start with one. You can change it whenever you want.</p>
            <button className="btn btn-main" onClick={() => setEdit(blank(1))}>Add my first ring</button>
          </div>
        ) : (
          <div className="grid items-center gap-6 md:grid-cols-[17rem_1fr]">
            <Rings rings={rings.map(g => ({ name: g.goal_name, color: g.ring_color, percentage: g.today_percentage ?? g.completion_percentage }))} className="mx-auto w-64 max-w-full"><Art name={rings.length && rings.every(r => (r.today_percentage ?? r.completion_percentage) >= 100) ? 'star' : 'daisy'} className="size-12" /></Rings>
            <ul className="space-y-3">
              {rings.map(g => <li key={g.id}><GoalRow g={g} onEdit={() => setEdit(g)} /></li>)}
              {free && <li><button className="btn btn-quiet w-full border-dashed" onClick={() => setEdit(blank(free))}>Add ring {free}</button></li>}
            </ul>
          </div>
        )}
      </Card>
      {me.goals.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-xl font-bold">More little goals</h2><button className="btn btn-quiet" onClick={() => setEdit(blank(null))}>Add a goal</button></div>
          {others.length === 0 && <p className="text-soft">Anything beyond your rings can live here, like stretching or glasses of water.</p>}
          <ul className="grid gap-3 sm:grid-cols-2">{others.map(g => <li key={g.id}><GoalRow g={g} onEdit={() => setEdit(g)} /></li>)}</ul>
          {resting.length > 0 && <><h3 className="mb-2 mt-5 font-bold">Resting</h3><ul className="flex flex-wrap gap-2">{resting.map(g => <li key={g.id}><button className="chip" onClick={() => setEdit(g)}>{g.goal_name}</button></li>)}</ul></>}
        </Card>
      )}
      <Streaks />
      {edit && <GoalEditor goal={edit} rings={rings} onSave={save} onClose={() => setEdit(null)} midweek={!sunday && !!edit.id} />}
    </div>
  )
}

function GoalRow({ g, onEdit }: { g: Goal; onEdit: () => void }) {
  const { call, refresh, celebrate } = useClub()
  const [busy, setBusy] = useState(false), [amount, setAmount] = useState('1')
  const daily = g.frequency === 'daily'
  const value = daily ? g.today_value ?? 0 : g.current_value
  const pct = daily ? g.today_percentage ?? 0 : g.completion_percentage
  const add = async (n: number) => {
    setBusy(true)
    const { data } = await call<Pick<Celebration, 'id' | 'kind' | 'milestone' | 'label' | 'ring_color'>[]>('add_custom_progress', { p_goal_id: g.id, p_amount: n })
    if (data?.length) celebrate(data)
    await refresh(); setBusy(false)
  }
  return (
    <div className="rounded-2xl bg-white p-3.5" style={{ boxShadow: `inset 5px 0 0 ${COLORS[g.ring_color].deep}` }}>
      <div className="flex items-start justify-between gap-2 pl-1.5">
        <div className="min-w-0">
          <h3 className="font-bold [overflow-wrap:anywhere]">{g.goal_name}</h3>
          <p className="text-sm"><b className="text-base tabular-nums">{num(value)}</b> of {num(g.target_value)} {g.unit}{daily && ' today'} · <b className="tabular-nums">{Math.round(pct)}%</b></p>
        </div>
        <button className="btn btn-quiet !min-h-10 shrink-0 text-sm" onClick={onEdit} aria-label={`Change ${g.goal_name}`}>Change</button>
      </div>
      <div className="mt-2 pl-1.5"><Bar percentage={pct} color={g.ring_color} label={g.goal_name} />
        {daily && <p className="mt-1.5 text-sm text-soft">{g.current_value} of {g.days_target} days this week</p>}
        {g.description && <p className="mt-1 text-sm text-soft [overflow-wrap:anywhere]">{g.description}</p>}
        {g.adjusted_on && <p className="mt-1 text-sm text-soft">Adjusted {day(g.adjusted_on, { weekday: 'long' })}. Started the week at {num(g.original.target_value)} {g.original.unit}.</p>}
        {g.goal_type === 'custom' && (
          <div className="mt-2 flex gap-2">
            <input type="number" inputMode="decimal" min="0" step="any" value={amount} onChange={e => setAmount(e.target.value)} className="field !w-20" aria-label={`Amount of ${g.unit}`} />
            <button className="btn btn-main" disabled={busy || !(+amount > 0)} onClick={() => add(+amount)}>Add</button>
            <button className="btn btn-quiet" disabled={busy || !(+amount > 0) } onClick={() => add(-+amount)}>Take back</button>
          </div>
        )}
      </div>
    </div>
  )
}

function Streaks() {
  const { me: { streaks: s } } = useClub()
  const line = s.days > 0 ? `${s.days} active ${s.days === 1 ? 'day' : 'days in a row'}`
    : s.last_days > 1 ? `You showed up ${s.last_days} days in a row last time. That still counts.` : 'A fresh start is always open.'
  return (
    <Card tape="butter">
      <h2 className="mb-3 text-xl font-bold">Showing up</h2>
      <div className="flex items-center gap-4"><Art name={s.days > 0 ? 'sun' : 'sprout'} className="size-14" move /><p className="font-hand text-lg font-bold">{line}</p></div>
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[[s.best_days, 'longest run of days'], [s.weeks, 'active weeks in a row'], [s.goal_weeks, 'weeks in a row with a goal met']].map(([n, l]) => (
          <div key={l} className="flex flex-col-reverse justify-end rounded-2xl bg-white px-2 py-3"><dt className="text-sm text-soft">{l}</dt><dd className="font-hand text-2xl font-extrabold">{n}</dd></div>
        ))}
      </dl>
    </Card>
  )
}
