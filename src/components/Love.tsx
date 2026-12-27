'use client'
import { motion } from 'motion/react'
import { useRef, useState } from 'react'
import { useClub, useRows } from '@/lib/club'
import { supabase } from '@/lib/supabase'
import type { Celebration, LibraryNote, Message } from '@/lib/types'
import { JAR, NOTE_TABS } from '@/lib/words'
import { Art, ART_NAMES, artLabel } from './Art'
import { chime, Confetti } from './Joy'
import { Photo, Sheet, uploadImage } from './ui'

export interface LoveStart { tab: string; celebration?: Celebration; reply?: Message }
export const useLibrary = () => useRows<LibraryNote>(() => supabase.from('message_library').select('id,category,content,is_custom').order('is_custom', { ascending: false }).order('created_at'))

/** Sends once, even if the button is tapped twice or the first try got lost on the way. */
export function useSend() {
  const { call, refresh, say, friend, home } = useClub()
  const id = useRef(crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const send = async (m: { message_type: string; content?: string; sticker_url?: string | null; celebration_id?: string; reply_to?: string }) => {
    if (!friend) { say('Your bestie hasn’t joined yet. Invite them from settings first.'); return false }
    setBusy(true)
    const { failed } = await call('send_love', { p: { id: id.current, ...m } })
    setBusy(false)
    if (failed) return false
    id.current = crypto.randomUUID()
    if (home?.me.preferences.haptics !== false) navigator.vibrate?.(15)
    say(`On its way to ${friend.display_name}.`)
    refresh()
    return true
  }
  return { send, busy }
}

export function LoveSheet({ start, onClose }: { start: LoveStart; onClose: () => void }) {
  const { me, friend, say } = useClub()
  const library = useLibrary()
  const { send, busy } = useSend()
  const [tab, setTab] = useState(start.tab), [text, setText] = useState(''), [sticker, setSticker] = useState<string | null>(null), [file, setFile] = useState<File | null>(null)
  const link = { celebration_id: start.celebration?.id, reply_to: start.reply?.id }
  const go = async (m: { message_type: string; content?: string; sticker_url?: string | null }) => { if (await send({ ...m, ...link })) onClose() }
  const tabs = [...NOTE_TABS, { key: 'sticker', label: 'Stickers', type: 'sticker' }, { key: 'write', label: 'Write your own', type: 'message' }]
  const current = tabs.find(t => t.key === tab)!
  const write = async () => {
    try { await go({ message_type: 'message', content: text, sticker_url: file ? await uploadImage(file, 'love', me.id) : sticker }) } catch (e) { say((e as Error).message) }
  }
  return (
    <Sheet title={friend ? `A little love for ${friend.display_name}` : 'A little love'} onClose={onClose}>
      {start.reply && <p className="mb-3 rounded-2xl bg-pink px-4 py-2 [overflow-wrap:anywhere]">Replying to: {start.reply.content || 'their sticker'}</p>}
      <div className="mb-4 flex flex-wrap gap-2" role="tablist">{tabs.map(t => <button key={t.key} role="tab" aria-selected={t.key === tab} className="chip" onClick={() => setTab(t.key)}>{t.label}</button>)}</div>
      {tab === 'sticker' && <div className="grid grid-cols-4 gap-2">{ART_NAMES.map(n => <button key={n} disabled={busy} onClick={() => go({ message_type: 'sticker', sticker_url: `art:${n}` })} className="grid place-items-center rounded-2xl bg-white p-2 hover:bg-lavender" aria-label={`Send ${artLabel(n)}`}><Art name={n} className="size-14" /></button>)}</div>}
      {tab === 'write' && (
        <div className="space-y-3">
          <textarea className="field font-hand text-lg" rows={4} maxLength={500} autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="Say it your way" aria-label="Your message" />
          <div className="flex gap-2 overflow-x-auto pb-1">{ART_NAMES.map(n => <button key={n} aria-pressed={sticker === `art:${n}`} aria-label={`Add ${artLabel(n)}`} onClick={() => { setFile(null); setSticker(s => s === `art:${n}` ? null : `art:${n}`) }} className="shrink-0 rounded-2xl border-2 border-transparent bg-white p-1.5 aria-pressed:border-ink"><Art name={n} className="size-10" /></button>)}</div>
          <label className="block"><span className="mb-1 block font-bold">Or add a GIF or picture</span><input type="file" accept="image/gif,image/*" className="field" onChange={e => { setFile(e.target.files?.[0] ?? null); setSticker(null) }} /></label>
          <button className="btn btn-main w-full" disabled={busy || !(text.trim() || sticker || file)} onClick={write}>{busy ? 'Sending…' : 'Send it'}</button>
        </div>
      )}
      {tab !== 'sticker' && tab !== 'write' && (
        <ul className="space-y-2">
          {library?.filter(n => n.category === tab).map(n => <li key={n.id}><button disabled={busy} onClick={() => go({ message_type: current.type, content: n.content })} className="w-full rounded-2xl border border-line bg-white px-4 py-3 text-left font-hand text-lg leading-snug hover:bg-lavender">{n.content}</button></li>)}
          <li><button className="btn btn-quiet w-full" onClick={() => setTab('write')}>Write your own</button></li>
        </ul>
      )}
    </Sheet>
  )
}

const JAR_COLORS = ['#f8bccd', '#fbd98a', '#c9e0bf', '#d8c8f8', '#ffc9a8']

/** The Friendship Boost Jar: shake out a random note, then send it as it is or make it yours. */
export function BoostJar() {
  const { friend } = useClub()
  const library = useLibrary()
  const { send, busy } = useSend()
  const [from, setFrom] = useState('all'), [note, setNote] = useState<string | null>(null), [shake, setShake] = useState(0), [edit, setEdit] = useState(false)
  const pool = (library ?? []).filter(n => from === 'all' ? JAR.includes(n.category) : n.category === from)
  const draw = () => {
    const others = pool.filter(n => n.content !== note)
    const pick = (others.length ? others : pool)[Math.floor(Math.random() * (others.length || pool.length))]
    setEdit(false); setShake(s => s + 1); setNote(pick?.content ?? null)
  }
  return (
    <div className="grid items-center gap-5 sm:grid-cols-[13rem_1fr]">
      <button onClick={draw} disabled={!pool.length} aria-label="Draw a note from the jar" className="mx-auto">
        <motion.svg key={shake} viewBox="0 0 160 190" className="w-44" animate={shake ? { rotate: [0, -7, 7, -5, 5, 0] } : {}} transition={{ duration: 0.6 }} aria-hidden>
          <rect x="38" y="6" width="84" height="24" rx="8" fill="#ef9460" /><path d="M44 12h72M44 18h72M44 24h72" stroke="#d97a45" strokeWidth="1.5" />
          <path d="M40 30h80c4 14 24 18 24 44v84c0 16-10 24-24 24H40c-14 0-24-8-24-24V74c0-26 20-30 24-44Z" fill="#ffffffb0" stroke="#cbb9e6" strokeWidth="4" />
          {Array.from({ length: 13 }, (_, i) => {
            const x = 34 + (i * 37) % 88, y = 158 - Math.floor(i / 4) * 25 - (i % 3) * 5
            return <g key={i} transform={`rotate(${(i * 47) % 70 - 35} ${x} ${y})`}><rect x={x - 13} y={y - 9} width="26" height="18" rx="3" fill={JAR_COLORS[i % 5]} /><path d={i % 2 ? `M${x} ${y + 5}c-9-6-5-11 0-7 5-4 9 1 0 7Z` : `M${x - 7} ${y - 2}h14M${x - 7} ${y + 3}h9`} fill={i % 2 ? '#dc6690' : 'none'} stroke={i % 2 ? 'none' : '#43324f66'} strokeWidth="1.6" /></g>
          })}
          <path d="M28 80c0-12 6-18 10-22" stroke="#fff" strokeWidth="6" strokeLinecap="round" fill="none" />
          <g transform="translate(80 58)"><path d="M0 9C-14 0-9-10 0-3 9-10 14 0 0 9Z" fill="#f28bab" /></g>
        </motion.svg>
      </button>
      <div>
        {note === null ? <>
          <p className="mb-3">No win needed. Shake out a note any time and send it to {friend?.display_name ?? 'your bestie'}, just because.</p>
          <button className="btn btn-main" onClick={draw} disabled={!pool.length}>Send a little love</button>
        </> : (
          <motion.div key={note + shake} initial={{ y: 40, rotate: -6, opacity: 0 }} animate={{ y: 0, rotate: -1, opacity: 1 }} transition={{ type: 'spring', bounce: 0.4 }} className="rounded-xl bg-butter p-4 shadow-md">
            {edit ? <textarea className="field font-hand text-lg" rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)} aria-label="Your note" autoFocus /> : <p className="min-h-16 font-hand text-xl font-bold leading-snug" aria-live="polite">{note}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn btn-main" disabled={busy || !note.trim()} onClick={async () => { if (await send({ message_type: 'jar', content: note })) setNote(null) }}>Send it</button>
              {!edit && <button className="btn btn-quiet" onClick={() => setEdit(true)}>Make it yours</button>}<button className="btn btn-quiet" onClick={draw}>Another</button>
            </div>
          </motion.div>
        )}
        <label className="mt-4 flex items-center gap-2 text-sm font-bold">Draw from <select className="field !w-auto !py-1.5" value={from} onChange={e => setFrom(e.target.value)}>
          <option value="all">everything</option>{JAR.map(k => <option key={k} value={k}>{NOTE_TABS.find(t => t.key === k)!.label}</option>)}</select></label>
        {library && !pool.length && <p className="mt-2 text-sm">This part of the jar is empty. Add notes to it in your message library.</p>}
      </div>
    </div>
  )
}

/** Unread messages wait as sealed envelopes; opening one is the fun part. */
export function Sealed({ onReply }: { onReply: (s: LoveStart) => void }) {
  const { me, friend, home, refresh, call } = useClub()
  const rows = useRows<Message>(() => supabase.from('messages').select('*').eq('recipient_id', me.id).is('read_at', null).order('created_at').limit(20))
  const [open, setOpen] = useState<Message | null>(null)
  if (!rows?.length && !open) return null
  const show = async (m: Message) => { setOpen(m); if (home?.me.preferences.sound) chime(); await call('open_message', { p_id: m.id }) }
  const close = () => { setOpen(null); refresh() }
  return (
    <section className="card !border-0 !bg-pink">
      <h2 className="text-xl font-bold">{!rows?.length ? 'All caught up' : rows.length === 1 ? 'A note is waiting for you' : `${rows.length} notes are waiting for you`}</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        {rows?.map((m, i) => (
          <button key={m.id} onClick={() => show(m)} aria-label={`Open note ${i + 1} from ${friend?.display_name}`}>
            <svg viewBox="0 0 96 68" className="bob w-24 drop-shadow" style={{ animationDelay: `${i * -0.7}s` }} aria-hidden><rect x="2" y="2" width="92" height="64" rx="8" fill="#fffdf8" stroke="#e6a9bc" strokeWidth="2.5" /><path d="M4 8 48 40 92 8" fill="none" stroke="#e6a9bc" strokeWidth="2.5" /><path d="M48 50c-16-9-11-20 0-12 11-8 16 3 0 12Z" fill="#dc6690" /></svg>
          </button>
        ))}
      </div>
      {open && (
        <Sheet title={`From ${friend?.display_name ?? 'your bestie'}`} onClose={close}>
          {home?.me.preferences.confetti !== false && <Confetti count={18} />}
          <motion.div initial={{ scale: 0.7, rotate: -8, opacity: 0 }} animate={{ scale: 1, rotate: -1, opacity: 1 }} transition={{ type: 'spring', bounce: 0.45 }} className="grid place-items-center gap-3 rounded-xl bg-butter px-5 py-8 text-center shadow-md">
            {open.sticker_url?.startsWith('art:') && <Art name={open.sticker_url.slice(4)} className="size-32" move />}
            {open.sticker_url && !open.sticker_url.startsWith('art:') && <Photo path={open.sticker_url} alt="A picture for you" className="max-h-72 min-h-24 rounded-2xl object-contain" />}
            {open.content && <p className="font-hand text-2xl font-bold leading-snug [overflow-wrap:anywhere]">{open.content}</p>}
          </motion.div>
          <div className="mt-5 flex gap-2"><button className="btn btn-main flex-1" onClick={() => { const m = open; close(); onReply({ tab: 'write', reply: m }) }}>Write back</button><button className="btn btn-quiet flex-1" onClick={() => { const m = open; close(); onReply({ tab: 'sticker', reply: m }) }}>Send a sticker</button></div>
        </Sheet>
      )}
    </section>
  )
}
