'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import { Art } from './Art'
import type { Color } from '@/lib/types'
import { COLORS } from '@/lib/words'

export function Card({ children, className = '', tape, id }: { children: ReactNode; className?: string; tape?: Color; id?: string }) {
  return (
    <section id={id} className={`card relative ${className}`}>
      {tape && <span aria-hidden className="tape left-6" style={{ background: `repeating-linear-gradient(90deg, ${COLORS[tape].soft} 0 8px, #fff9 8px 11px), ${COLORS[tape].soft}` }} />}
      {children}
    </section>
  )
}

/** A panel that slides up on phones and sits in the middle on bigger screens. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close() }, [])
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === ref.current) onClose() }} aria-label={title}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-paper p-0 text-ink backdrop:bg-[#43324f66] sm:m-auto sm:max-w-lg sm:rounded-3xl">
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="pt-1 text-xl font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="btn btn-quiet size-11 shrink-0 !p-0 text-xl" aria-label="Close">×</button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block font-bold">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-soft">{hint}</span>}
    </label>
  )
}

export function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2">
      <span><span className="font-bold">{label}</span>{hint && <span className="block text-sm text-soft">{hint}</span>}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={e => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className="relative h-8 w-14 shrink-0 rounded-full bg-[#b9acbf] transition-colors after:absolute after:left-1 after:top-1 after:size-6 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-[#6c9a60] peer-checked:after:translate-x-6 peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[#8f70d6]" />
    </label>
  )
}

const links = new Map<string, Promise<string | null>>()
export function useFile(path: string | null) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setUrl(null)
    if (!path) return
    if (!links.has(path)) links.set(path, supabase.storage.from('club').createSignedUrl(path, 3600 * 6).then(r => r.data?.signedUrl ?? null))
    links.get(path)!.then(u => { if (!u) links.delete(path); if (live) setUrl(u) })
    return () => { live = false }
  }, [path])
  return url
}

export function Photo({ path, alt, className = '' }: { path: string; alt: string; className?: string }) {
  const url = useFile(path)
  return url ? <img src={url} alt={alt} className={className} /> : <span className={`block animate-pulse bg-lavender ${className}`} />
}

/** 'art:tulip' or a file path. */
export function Avatar({ value, name, className = 'size-12' }: { value: string; name: string; className?: string }) {
  const art = value.startsWith('art:') ? value.slice(4) : null
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full border-2 border-white bg-lavender shadow-sm ${className}`}>
      {art ? <Art name={art} className="size-[78%]" label={`${name}’s avatar`} /> : <Photo path={value} alt={`${name}’s avatar`} className="size-full object-cover" />}
    </span>
  )
}

export function Sticker({ value, className = 'size-20' }: { value: string; className?: string }) {
  return value.startsWith('art:') ? <Art name={value.slice(4)} className={className} move label={`${value.slice(4)} sticker`} />
    : <Photo path={value} alt="A picture from your bestie" className="max-h-56 min-h-20 min-w-20 max-w-full rounded-2xl object-contain" />
}

/** Shrinks a photo and, by redrawing it, drops hidden details such as where it was taken. */
export async function uploadImage(file: File, folder: 'activity' | 'avatar' | 'love', userId: string, max = 1600): Promise<string> {
  let blob: Blob = file, ext = 'jpg'
  if (file.type === 'image/gif' && folder === 'love') {
    if (file.size > 8 * 1024 * 1024) throw new Error('That GIF is over 8 MB. Try a smaller one.')
    ext = 'gif'
  } else {
    const bmp = await createImageBitmap(file).catch(() => null)
    if (!bmp) throw new Error('We couldn’t read that picture. A JPEG or PNG should work.')
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height)
    blob = await new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('That picture didn’t work.'))), 'image/jpeg', 0.85))
  }
  const path = `${userId}/${folder}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from('club').upload(path, blob, { contentType: blob.type })
  if (error) throw new Error('The picture didn’t upload. Try again?')
  return path
}
