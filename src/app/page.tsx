'use client'
import Link from 'next/link'
import { useState } from 'react'
import { Art } from '@/components/Art'
import { FeedList } from '@/components/Feed'
import { LoveSheet, type LoveStart } from '@/components/Love'
import { Bar, Rings } from '@/components/Rings'
import { Avatar, Card, Photo, Sheet } from '@/components/ui'
import { useClub } from '@/lib/club'
import type { Challenge, Color } from '@/lib/types'
import { ACTIVITIES, addDays, CHALLENGES, COLORS, day, minutes, MOODS, num } from '@/lib/words'

export default function HomePage() {
  const { home, me, friend } = useClub()
  const [love, setLove] = useState<LoveStart | null>(null)
  if (!home) return null
  return (
    <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-5">
        <Card tape="pink" className="!p-4 sm:!p-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
            <h1 className="text-2xl font-extrabold">Our week</h1>
            <p className="text-soft">{day(me.week_start)} to {day(addDays(me.week_start, 6))}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-6">
            <Garden name={me.display_name} avatar={me.avatar_url} overall={me.overall} mood={home.moods.find(m => m.user_id === me.id)}
              goals={me.goals.filter(g => g.active).map(g => ({ name: g.goal_name, color: g.ring_color, position: g.ring_position, percentage: g.today_percentage ?? g.completion_percentage, daily: g.frequency === 'daily' }))}
              empty={<Link href="/wins" className="btn btn-main w-full text-sm">Set my goals</Link>} />
            {friend ? (
              <Garden name={friend.display_name} avatar={friend.avatar_url} overall={friend.overall} mood={home.moods.find(m => m.user_id === friend.id)}
                goals={friend.goals.map(g => ({ name: g.goal_name, color: g.ring_color, position: g.ring_position, percentage: g.percentage, daily: g.frequency === 'daily' }))}
                empty={<p className="text-center text-sm text-soft">Still picking goals. A little nudge?</p>} />
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[#d6c9dc] p-4 text-center">
                <Art name="tea" className="size-16" move />
                <p className="font-hand font-bold">This spot is saved for your bestie</p>
                <Link href="/settings#invite" className="btn btn-main text-sm">Invite them</Link>
              </div>
            )}
          </div>
          {friend && (
            <button onClick={() => setLove({ tab: 'boost' })} className="btn btn-main mt-5 w-full"><Art name="heart" className="size-6" /> Send {friend.display_name} a boost</button>
          )}
        </Card>
        <DailyHello />
        <Challenges />
      </div>
      <div className="space-y-5">
        <Card tape="butter">
          <div className="mb-3 flex items-baseline justify-between"><h2 className="text-xl font-bold">Lately</h2><Link href="/love" className="font-bold underline underline-offset-4">See all</Link></div>
          <FeedList limit={6} onReply={setLove} />
        </Card>
        {home.shared.length > 0 && (
          <Card>
            <h2 className="mb-3 text-xl font-bold">Shared with each other</h2>
            <ul className="space-y-4">
              {home.shared.map(s => (
                <li key={s.id}>
                  <p className="font-bold">{ACTIVITIES[s.activity_type]?.emoji} {s.user_id === me.id ? 'You' : friend?.display_name}: {ACTIVITIES[s.activity_type]?.label}</p>
                  <p className="text-sm text-soft">{[day(s.local_date), s.duration_minutes && minutes(s.duration_minutes), s.steps && `${num(s.steps)} steps`].filter(Boolean).join(' · ')}</p>
                  {s.notes && <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">{s.notes}</p>}
                  {s.photo_url && <Photo path={s.photo_url} alt="Shared workout photo" className="mt-2 max-h-64 min-h-24 w-full rounded-2xl object-cover" />}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      {love && <LoveSheet start={love} onClose={() => setLove(null)} />}
    </div>
  )
}

function Garden({ name, avatar, overall, goals, mood, empty }: {
  name: string; avatar: string; overall: number; mood?: { mood: string; note: string }; empty: React.ReactNode
  goals: { name: string; color: Color; position: number | null; percentage: number; daily: boolean }[]
}) {
  const rings = goals.filter(g => g.position).sort((a, b) => a.position! - b.position!)
  const extra = goals.filter(g => !g.position)
  return (
    <div className="min-w-0">
      <div className="mb-3 flex items-center gap-2">
        <Avatar value={avatar} name={name} className="size-10" />
        <div className="min-w-0">
          <h2 className="truncate text-lg font-bold leading-tight">{name}</h2>
          <p className="text-sm text-soft">{overall}% of the week</p>
        </div>
      </div>
      <Rings rings={rings} className="mx-auto w-full max-w-48"><Art name={mood ? MOODS[mood.mood].art : rings.length && rings.every(r => r.percentage >= 100) ? 'star' : 'daisy'} className="size-[17%]" /></Rings>
      {mood?.note && <p className="mt-2 text-center text-sm [overflow-wrap:anywhere]">“{mood.note}”</p>}
      {goals.length === 0 && <div className="mt-3">{empty}</div>}
      <ul className="mt-3 space-y-1.5 text-sm">
        {[...rings, ...extra].map((g, i) => (
          <li key={i} className="flex items-baseline gap-2">
            <span aria-hidden className="size-3 shrink-0 translate-y-0.5 rounded-full" style={{ background: COLORS[g.color].deep }} />
            <span className="min-w-0 flex-1 truncate">{g.name}{g.daily && <span className="text-soft"> today</span>}</span>
            <b className="tabular-nums">{Math.round(g.percentage)}%</b>
          </li>
        ))}
      </ul>
    </div>
  )
}

function DailyHello() {
  const { me, call, refresh, say, friend } = useClub()
  const [mood, setMood] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false)
  if (me.checked_in) return null
  const save = async () => {
    setBusy(true)
    const { failed } = await call('check_in_today', { p_mood: mood, p_note: note })
    if (!failed) { say(friend ? `${friend.display_name} can see how you’re doing.` : 'Noted. Be kind to yourself today.'); await refresh() }
    setBusy(false)
  }
  return (
    <Card tape="sage">
      <h2 className="text-xl font-bold">How’s today feeling?</h2>
      <p className="text-soft">A quick hello between friends. Your bestie sees this one.</p>
      <div className="mt-3 flex justify-between gap-1" role="radiogroup" aria-label="Mood">
        {Object.entries(MOODS).map(([k, m]) => (
          <button key={k} role="radio" aria-checked={mood === k} onClick={() => setMood(k)} className={`flex flex-1 flex-col items-center rounded-2xl border-2 py-2 text-sm font-bold ${mood === k ? 'border-ink bg-white' : 'border-transparent'}`}>
            <Art name={m.art} className="size-11" />{m.label}
          </button>
        ))}
      </div>
      {mood && (
        <div className="mt-3 flex gap-2">
          <input className="field" maxLength={200} value={note} onChange={e => setNote(e.target.value)} placeholder="Add a few words, if you like" aria-label="A few words" />
          <button className="btn btn-main shrink-0" disabled={busy} onClick={save}>Say hi</button>
        </div>
      )}
    </Card>
  )
}

function Challenges() {
  const { home, me, friend, call, refresh } = useClub()
  const [picking, setPicking] = useState(false), [busy, setBusy] = useState(false)
  const act = async (fn: string, args: Record<string, unknown>) => { setBusy(true); const r = await call(fn, args); await refresh(); setBusy(false); return !r.failed }
  const list = home!.challenges.filter(c => c.mine?.response !== 'skipped')
  return (
    <Card tape="lavender">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Challenges we’re doing together</h2>
        <button className="btn btn-quiet shrink-0" onClick={() => setPicking(true)}>Start one</button>
      </div>
      {list.length === 0 && <p className="text-soft">None this week, and that’s fine. Pick one if you two feel like teaming up.</p>}
      <ul className="space-y-4">{list.map(c => <Row key={c.id} c={c} />)}</ul>
      {picking && (
        <Sheet title="Pick a challenge for this week" onClose={() => setPicking(false)}>
          <p className="mb-3 text-soft">Runs through Saturday. {friend ? `${friend.display_name} can join or skip.` : 'Your bestie can join once they’re here.'} Joining shares your total for the challenge, never the details.</p>
          <ul className="space-y-2">
            {CHALLENGES.map(t => (
              <li key={t.title}><button disabled={busy} onClick={async () => { if (await act('start_challenge', { p: t })) setPicking(false) }} className="w-full rounded-2xl border-2 border-line bg-white p-4 text-left hover:border-[#8f70d6]">
                <b className="font-hand text-lg">{t.title}</b><span className="block text-soft">{t.description}</span></button></li>
            ))}
          </ul>
        </Sheet>
      )}
    </Card>
  )

  function Row({ c }: { c: Challenge }) {
    const invited = !c.mine || c.mine.response === 'invited'
    const over = me.today > c.end_date
    return (
      <li className="rounded-2xl bg-white p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-bold">{c.title}</h3>
          {c.completed_at && <Art name="star" className="size-8" move label="Finished" />}
        </div>
        <p className="mb-2 text-sm text-soft">{c.description}</p>
        {invited ? (
          <div className="flex gap-2">
            <button className="btn btn-main flex-1" disabled={busy} onClick={() => act('answer_challenge', { p_id: c.id, p_response: 'joined' })}>Join in</button>
            <button className="btn btn-quiet flex-1" disabled={busy} onClick={() => act('answer_challenge', { p_id: c.id, p_response: 'skipped' })}>Skip this one</button>
          </div>
        ) : (
          <>
            <Bar percentage={c.percentage} color="lavender" label={c.title} />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 text-sm">
              <span><b>{c.percentage}%</b> {c.completed_at ? 'and done. You two!' : over ? 'and a lovely effort' : 'there'} <span className="text-soft">· you’ve added {num(c.mine!.progress)}</span></span>
              <span className="text-soft">{friend && (c.friend_response === 'joined' ? `${friend.display_name} is in` : c.friend_response === 'skipped' ? 'Just you this time' : `Waiting for ${friend.display_name}`)}</span>
            </div>
            {c.created_by === me.id && !c.completed_at && <button className="mt-1 text-sm font-bold underline underline-offset-4" disabled={busy} onClick={() => act('end_challenge', { p_id: c.id })}>End this challenge</button>}
          </>
        )}
      </li>
    )
  }
}
