'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { ClubProvider, useClub, useRows } from '@/lib/club'
import { supabase } from '@/lib/supabase'
import { ago } from '@/lib/words'
import { Art } from './Art'
import { JoyCard } from './Joy'
import { Avatar, Sheet } from './ui'

const OPEN = ['/welcome', '/join', '/reset']
const NAV = [
  { href: '/', label: 'Home', art: 'daisy' }, { href: '/wins', label: 'My wins', art: 'star' }, { href: '/check-in', label: 'Check in', art: 'sprout' },
  { href: '/love', label: 'A little love', art: 'heart' }, { href: '/memories', label: 'Memories', art: 'mushroom' },
]

export function Shell({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user"><ClubProvider><Frame>{children}</Frame></ClubProvider></MotionConfig>
}

function Frame({ children }: { children: ReactNode }) {
  const { session, ready, home, toast, offline, refresh } = useClub()
  const path = usePathname(), router = useRouter()
  const [bell, setBell] = useState(false)
  const open = OPEN.includes(path)
  useEffect(() => { if (ready && !session && !open) router.replace('/welcome') }, [ready, session, open, router])
  useEffect(() => { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {}) }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [path])

  const toastBox = (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 md:bottom-6">
      <AnimatePresence>
        {toast && <motion.p initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} className="max-w-md rounded-2xl bg-ink px-4 py-3 font-semibold text-[#fff8ec] shadow-lg">{toast}</motion.p>}
      </AnimatePresence>
    </div>
  )
  if (open) return <main className="mx-auto max-w-md px-4 py-10">{children}{toastBox}</main>
  if (!home) return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <Art name="sprout" className="mx-auto size-20" move />
        <p className="mt-3 font-hand text-lg">{offline ? 'We can’t reach the club right now.' : 'Opening the journal…'}</p>
        {offline && <button className="btn btn-main mt-4" onClick={refresh}>Try again</button>}
      </div>
    </main>
  )
  const { me } = home
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-white">Skip to content</a>
      <header className="mx-auto flex max-w-5xl items-center gap-2 px-4 pb-2 pt-[max(.9rem,env(safe-area-inset-top))]">
        <Link href="/" className="mr-auto flex items-center gap-2 font-hand text-lg font-extrabold leading-tight"><Art name="tulip" className="size-9" /><span>The Little Wins Club</span></Link>
        <button onClick={() => setBell(true)} className="btn btn-quiet relative size-11 !p-0" aria-label={`Notifications, ${home.unread_notifications} new`}>
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4ZM10 21h4" /></svg>
          {home.unread_notifications > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-[#b83a69] px-1 text-xs font-bold leading-5 text-white">{home.unread_notifications > 9 ? '9+' : home.unread_notifications}</span>}
        </button>
        <Link href="/settings" aria-label="Your profile and settings"><Avatar value={me.avatar_url} name={me.display_name} className="size-11" /></Link>
      </header>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:static md:mx-auto md:max-w-5xl md:border-0 md:bg-transparent md:px-4 md:pb-2">
        <ul className="mx-auto flex max-w-lg justify-around md:mx-0 md:max-w-none md:justify-start md:gap-2">
          {NAV.map(n => {
            const here = path === n.href
            return (
              <li key={n.href} className="flex-1 md:flex-none">
                <Link href={n.href} aria-current={here ? 'page' : undefined}
                  className={`flex flex-col items-center gap-0.5 px-1 py-2 text-xs font-bold md:flex-row md:rounded-full md:px-4 md:text-base ${here ? 'text-ink md:bg-white md:shadow-sm' : 'text-soft'}`}>
                  <span className={`rounded-full px-3 py-0.5 transition-colors md:p-0 ${here ? 'bg-lavender md:bg-transparent' : ''}`}><Art name={n.art} className={`size-6 ${here ? '' : 'opacity-70 saturate-50'}`} /></span>
                  <span className="whitespace-nowrap">{n.label}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
      <main id="main" className="mx-auto max-w-5xl px-4 pb-32 pt-3 md:pb-16">
        {offline && <p className="mb-4 rounded-2xl bg-butter px-4 py-2 font-semibold">You’re offline, so this may be a little behind.</p>}
        {children}
      </main>
      <JoyCard />
      {toastBox}
      {bell && <Notifications onClose={() => setBell(false)} />}
    </>
  )
}

function Notifications({ onClose }: { onClose: () => void }) {
  const { me, refresh } = useClub()
  const rows = useRows<{ id: string; title: string; body: string; url: string; created_at: string; read_at: string | null }>(() =>
    supabase.from('notifications').select('id,title,body,url,created_at,read_at').order('created_at', { ascending: false }).limit(30))
  const close = async () => {
    onClose()
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', me.id).is('read_at', null)
    refresh()
  }
  return (
    <Sheet title="Notifications" onClose={close}>
      {rows?.length === 0 && <p className="py-6 text-center text-soft">Nothing yet. Kudos, nudges and little wins will land here.</p>}
      <ul className="space-y-2">
        {rows?.map(n => (
          <li key={n.id}><Link href={n.url} onClick={close} className={`block rounded-2xl px-4 py-3 ${n.read_at ? 'bg-white' : 'bg-lavender'}`}>
            <span className="block font-bold">{n.title}</span>{n.body && <span className="block [overflow-wrap:anywhere]">{n.body}</span>}<span className="text-sm text-soft">{ago(n.created_at)}</span>
          </Link></li>
        ))}
      </ul>
    </Sheet>
  )
}
