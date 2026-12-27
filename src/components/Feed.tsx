'use client'
import { useMemo } from 'react'
import { useClub, useRows } from '@/lib/club'
import { supabase } from '@/lib/supabase'
import type { Celebration, Message } from '@/lib/types'
import { ago, celebrationText } from '@/lib/words'
import { Art } from './Art'
import { ORDER } from './Joy'
import type { LoveStart } from './Love'
import { Sticker } from './ui'

const KIND: Record<string, string> = { nudge: 'nudged', sticker: 'sent a sticker', jar: 'drew a note from the Boost Jar' }

/** One check-in can set off several celebrations. Keep them together, best news first. */
function bursts(wins: Celebration[]) {
  const out: Celebration[][] = []
  for (const w of wins) {
    const last = out.at(-1)
    if (last && last[0].user_id === w.user_id && Date.parse(last.at(-1)!.created_at) - Date.parse(w.created_at) < 2000) last.push(w)
    else out.push([w])
  }
  return out.map(b => b.sort((x, y) => ORDER.indexOf(x.kind) - ORDER.indexOf(y.kind) || (y.milestone ?? 0) - (x.milestone ?? 0)))
}

/** Little wins and messages from both friends, newest first. */
export function FeedList({ limit, onReply }: { limit: number; onReply: (s: LoveStart) => void }) {
  const { me, friend } = useClub()
  const wins = useRows<Celebration>(() => supabase.from('celebrations').select('id,user_id,kind,milestone,label,ring_color,created_at').order('created_at', { ascending: false }).limit(limit), [limit])
  const notes = useRows<Message>(() => supabase.from('messages').select('*').order('created_at', { ascending: false }).limit(limit), [limit])
  const items = useMemo(() => [
    ...bursts(wins ?? []).map(c => ({ at: c[0].created_at, c, m: null as Message | null })), ...(notes ?? []).map(m => ({ at: m.created_at, c: null, m })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit), [wins, notes, limit])
  if (!wins || !notes) return <p className="text-soft">Turning the page…</p>
  if (!items.length) return <div className="flex items-center gap-3"><Art name="sprout" className="size-14" /><p>Little wins and kind words will gather here.</p></div>
  return (
    <ul className="space-y-3">
      {items.map(({ c: burst, m }) => {
        if (burst) {
          const [c, ...rest] = burst
          const theirs = c.user_id !== me.id
          const t = celebrationText(c, theirs ? friend?.display_name ?? 'Your bestie' : null)
          return (
            <li key={c.id} className="flex items-start gap-3">
              <Art name={t.art} className="size-10" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{t.title}</p>
                {[...new Set(rest.filter(r => r.kind !== 'activity').map(r => celebrationText(r, theirs ? friend?.display_name ?? 'Your bestie' : null).title))].map(x => <p key={x} className="text-sm [overflow-wrap:anywhere]">{x}</p>)}
                <p className="text-sm text-soft">{ago(c.created_at)}</p>
                {theirs && c.kind !== 'ring_progress' && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <button className="chip" onClick={() => onReply({ tab: 'boost', celebration: c })}>💗 Boost</button>
                    <button className="chip" onClick={() => onReply({ tab: 'sticker', celebration: c })}>🌷 Sticker</button>
                    <button className="chip" onClick={() => onReply({ tab: 'celebrations', celebration: c })}>✨ Celebrate</button>
                    <button className="chip" onClick={() => onReply({ tab: 'write', celebration: c })}>💌 Write</button>
                  </div>
                )}
              </div>
            </li>
          )
        }
        const mine = m!.sender_id === me.id
        const sealed = !mine && !m!.read_at
        return (
          <li key={m!.id} className={`flex ${mine ? 'justify-end' : ''}`}>
            <div className={`max-w-[88%] rounded-3xl px-4 py-3 ${mine ? 'rounded-br-md bg-sage' : 'rounded-bl-md bg-pink'}`}>
              <p className="text-sm font-bold">{mine ? 'You' : friend?.display_name} {KIND[m!.message_type] ?? 'sent a little love'}</p>
              {sealed ? <p className="italic">A sealed note. Open it in A Little Love.</p> : <>
                {m!.sticker_url && <Sticker value={m!.sticker_url} className="my-1 size-20" />}
                {m!.content && <p className="font-hand text-lg leading-snug [overflow-wrap:anywhere]">{m!.content}</p>}</>}
              <p className="mt-0.5 flex items-center gap-3 text-sm">{ago(m!.created_at)}{mine && m!.read_at && <span>Opened</span>}
                {!mine && !sealed && <button className="min-h-8 font-bold underline underline-offset-4" onClick={() => onReply({ tab: 'write', reply: m! })}>Reply</button>}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
