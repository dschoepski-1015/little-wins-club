'use client'
import { useState } from 'react'
import { FeedList } from '@/components/Feed'
import { BoostJar, LoveSheet, Sealed, useLibrary, type LoveStart } from '@/components/Love'
import { Card, Field, Sheet } from '@/components/ui'
import { useClub } from '@/lib/club'
import { supabase } from '@/lib/supabase'
import type { LibraryNote } from '@/lib/types'
import { NOTE_TABS } from '@/lib/words'

export default function LovePage() {
  const { friend } = useClub()
  const [love, setLove] = useState<LoveStart | null>(null), [library, setLibrary] = useState(false), [limit, setLimit] = useState(20)
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <div className="space-y-5">
        <Sealed onReply={setLove} />
        <Card tape="peach"><h1 className="mb-4 text-2xl font-extrabold">The Boost Jar</h1><BoostJar /></Card>
        <Card>
          <h2 className="mb-3 text-xl font-bold">Send something else</h2>
          <div className="grid grid-cols-2 gap-2">
            {[['boost', '💗 A boost'], ['sticker', '🌷 A sticker'], ['reminders', '🌼 A gentle nudge'], ['write', '💌 My own words']].map(([t, l]) => <button key={t} className="btn btn-quiet" onClick={() => setLove({ tab: t })}>{l}</button>)}
          </div>
          <button className="mt-4 min-h-11 font-bold underline underline-offset-4" onClick={() => setLibrary(true)}>Edit my message library</button>
        </Card>
      </div>
      <Card tape="lavender">
        <h2 className="mb-3 text-xl font-bold">{friend ? `You and ${friend.display_name}` : 'Your friendship feed'}</h2>
        <FeedList limit={limit} onReply={setLove} />
        {limit < 200 && <button className="btn btn-quiet mt-4 w-full" onClick={() => setLimit(l => l + 40)}>Show more</button>}
      </Card>
      {love && <LoveSheet key={JSON.stringify(love)} start={love} onClose={() => setLove(null)} />}
      {library && <Library onClose={() => setLibrary(false)} />}
    </div>
  )
}

function Library({ onClose }: { onClose: () => void }) {
  const { refresh, say, call } = useClub()
  const notes = useLibrary()
  const [cat, setCat] = useState('just_because'), [text, setText] = useState(''), [edit, setEdit] = useState<LibraryNote | null>(null)
  const done = async (r: PromiseLike<{ error: { code?: string } | null }>, msg: string) => {
    const { error } = await r
    say(error ? (error.code === '23505' ? 'You already have that one.' : 'That didn’t save. Try again?') : msg)
    if (!error) { setText(''); setEdit(null); refresh() }
  }
  const t = supabase.from('message_library')
  return (
    <Sheet title="My message library" onClose={onClose}>
      <p className="mb-3 text-soft">Add inside jokes, reword anything, or take notes out. Your bestie only sees a note once you send it.</p>
      <Field label="Shelf"><select className="field" value={cat} onChange={e => { setCat(e.target.value); setEdit(null); setText('') }}>{NOTE_TABS.map(n => <option key={n.key} value={n.key}>{n.label}</option>)}</select></Field>
      <form className="mt-3 flex gap-2" onSubmit={e => { e.preventDefault(); const content = text.trim(); if (content) done(edit ? t.update({ content }).eq('id', edit.id) : t.insert({ category: cat, content }), edit ? 'Reworded.' : 'Added to the shelf.') }}>
        <input className="field" maxLength={300} value={text} onChange={e => setText(e.target.value)} placeholder="A new note" aria-label={edit ? 'Reword this note' : 'A new note'} /><button className="btn btn-main shrink-0" disabled={!text.trim()}>{edit ? 'Save' : 'Add'}</button>
      </form>
      <ul className="mt-4 divide-y divide-line">
        {notes?.filter(n => n.category === cat).map(n => (
          <li key={n.id} className="flex items-center gap-2 py-2"><span className="flex-1 font-hand [overflow-wrap:anywhere]">{n.content}</span>
            <button className="chip" onClick={() => { setEdit(n); setText(n.content) }} aria-label={`Edit: ${n.content}`}>Edit</button><button className="chip" onClick={() => done(t.delete().eq('id', n.id), 'Taken out.')} aria-label={`Remove: ${n.content}`}>Remove</button></li>
        ))}
      </ul>
      <button className="mt-3 min-h-11 font-bold underline underline-offset-4" onClick={async () => { if (!(await call('restore_library')).failed) { say('The original notes are back.'); refresh() } }}>Bring back the original notes</button>
    </Sheet>
  )
}
