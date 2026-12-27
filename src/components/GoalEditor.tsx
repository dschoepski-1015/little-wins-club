'use client'
import { useState } from 'react'
import type { Color, Goal, GoalDraft, GoalType } from '@/lib/types'
import { COLORS, GOALS } from '@/lib/words'
import { Field, Sheet, Toggle } from './ui'

export function GoalEditor({ goal, rings, midweek, onSave, onClose }: {
  goal: GoalDraft; rings: Goal[]; midweek: boolean; onSave: (g: GoalDraft | null, old: GoalDraft) => Promise<boolean>; onClose: () => void
}) {
  const [g, setG] = useState(goal), [target, setTarget] = useState(String(goal.target_value)), [busy, setBusy] = useState(false), [named, setNamed] = useState(!!goal.id)
  const meta = GOALS[g.goal_type]
  const set = (p: Partial<GoalDraft>) => setG(x => ({ ...x, ...p }))
  const pick = (t: GoalType) => {
    const m = GOALS[t]
    set({ goal_type: t, unit: m.unit, frequency: m.frequency[0], ...(named ? {} : { goal_name: '' }) })
    setTarget(String(m.target))
  }
  const run = async (next: GoalDraft | null) => { setBusy(true); if (await onSave(next, goal)) onClose(); else setBusy(false) }
  const ok = +target > 0 && +target <= (meta.max ?? 1_000_000) && g.unit.trim()
  return (
    <Sheet title={goal.id ? 'Change this goal' : 'A new goal'} onClose={onClose}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (ok) run({ ...g, goal_name: g.goal_name.trim() || meta.label, target_value: +target }) }}>
        <Field label="What are you counting?" hint={meta.counts}>
          <select className="field" value={g.goal_type} onChange={e => pick(e.target.value as GoalType)}>{Object.entries(GOALS).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}</select>
        </Field>
        <Field label="Name" hint="Your bestie sees this name and your percentage.">
          <input className="field" maxLength={40} value={g.goal_name} placeholder={meta.label} onChange={e => { setNamed(true); set({ goal_name: e.target.value }) }} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Target"><input className="field" type="number" inputMode="decimal" min="0" step="any" max={meta.max} required value={target} onChange={e => setTarget(e.target.value)} /></Field>
          <Field label="Unit"><input className="field" maxLength={24} required value={g.unit} readOnly={g.goal_type !== 'custom'} onChange={e => set({ unit: e.target.value })} /></Field>
        </div>
        {meta.frequency.length > 1 && (
          <fieldset><legend className="mb-1 font-bold">How often?</legend><div className="flex gap-2">
            {meta.frequency.map(f => <button type="button" key={f} className="chip" aria-pressed={g.frequency === f} onClick={() => set({ frequency: f })}>{f === 'daily' ? 'Every day' : 'Across the week'}</button>)}</div></fieldset>
        )}
        {g.frequency === 'daily' && (
          <Field label="How many days make it a good week?" hint="So a rest day never costs you the week."><select className="field" value={g.days_target} onChange={e => set({ days_target: +e.target.value })}>{[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n} value={n}>{n} {n === 1 ? 'day' : 'days'}</option>)}</select></Field>
        )}
        {g.active && (
          <fieldset><legend className="mb-1 font-bold">Where does it go?</legend><div className="flex flex-wrap gap-2">
            {[1, 2, 3].map(n => <button type="button" key={n} className="chip" aria-pressed={g.ring_position === n} onClick={() => set({ ring_position: n })}>{['Outer', 'Middle', 'Inner'][n - 1]} ring</button>)}
            <button type="button" className="chip" aria-pressed={g.ring_position === null} onClick={() => set({ ring_position: null })}>Not a ring</button></div>
            {g.ring_position && g.ring_position !== goal.ring_position && rings.some(r => r.ring_position === g.ring_position) && <p className="mt-1 text-sm text-soft">Trades places with “{rings.find(r => r.ring_position === g.ring_position)!.goal_name}”.</p>}
          </fieldset>
        )}
        <fieldset><legend className="mb-1 font-bold">Color</legend><div className="flex gap-3">
          {(Object.keys(COLORS) as Color[]).map(c => <button type="button" key={c} aria-label={COLORS[c].name} aria-pressed={g.ring_color === c} onClick={() => set({ ring_color: c })} className="size-11 rounded-full border-4 border-white outline-offset-1 aria-pressed:outline-3 aria-pressed:outline-ink" style={{ background: COLORS[c].deep }} />)}</div></fieldset>
        <Field label="Note to self (optional)" hint="Only you see this."><input className="field" maxLength={200} value={g.description} onChange={e => set({ description: e.target.value })} /></Field>
        {goal.id && <Toggle label="Active" hint="Turn off to let it rest without losing it." checked={g.active} onChange={v => set({ active: v, ring_position: v ? g.ring_position : null })} />}
        {midweek && <p className="rounded-2xl bg-butter px-4 py-2 text-sm">Changing plans midweek is fine. We’ll keep a note of how this goal started.</p>}
        <div className="flex gap-2">
          {goal.id && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(null)}>Remove</button>}
          <button className="btn btn-main flex-1" disabled={busy || !ok}>{busy ? 'Saving…' : 'Save goal'}</button>
        </div>
      </form>
    </Sheet>
  )
}
