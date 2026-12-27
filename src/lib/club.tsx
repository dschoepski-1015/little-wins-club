'use client'
import type { Session } from '@supabase/supabase-js'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { Celebration, Friend, Home, Me } from './types'

type Joy = Pick<Celebration, 'id' | 'kind' | 'milestone' | 'label' | 'ring_color'>
interface Club {
  session: Session | null
  ready: boolean
  home: Home | null
  me: Me
  friend?: Friend
  /** Goes up whenever something changed on either phone, so lists know to reload. */
  tick: number
  refresh: () => Promise<void>
  /** Calls the database. Shows a friendly message and returns `failed: true` if it was refused. */
  call: <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<{ data: T | null; failed: boolean }>
  say: (text: string) => void
  toast: string | null
  joy: Joy[]
  celebrate: (j: Joy[]) => void
  offline: boolean
}
const Ctx = createContext<Club | null>(null)
export const useClub = () => useContext(Ctx)!

export function ClubProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [home, setHome] = useState<Home | null>(null)
  const [tick, setTick] = useState(0)
  const [toast, setToast] = useState<string | null>(null)
  const [joy, setJoy] = useState<Joy[]>([])
  const [offline, setOffline] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const asked = useRef(0)
  const user = session?.user.id

  const say = useCallback((text: string) => {
    setToast(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToast(null), 5000)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => { setSession(s); if (!s) setHome(null) })
    return () => data.subscription.unsubscribe()
  }, [])

  const refresh = useCallback(async () => {
    if (!user) return
    const mine = ++asked.current
    const { data, error } = await supabase.rpc('home')
    if (mine !== asked.current) return // a newer answer is on its way
    if (error) {
      setOffline(true)
      // the account no longer exists, or the sign-in ended somewhere else
      if (error.code === '28000' || error.code === 'PGRST301') supabase.auth.signOut({ scope: 'local' })
      return
    }
    setOffline(false)
    setHome(data as Home)
    setTick(t => t + 1)
  }, [user])

  // Live updates from the other phone, plus a catch-up whenever the app comes back into view.
  useEffect(() => {
    if (!user) return
    refresh()
    let wait: ReturnType<typeof setTimeout>
    const soon = () => { clearTimeout(wait); wait = setTimeout(refresh, 250) }
    const channel = supabase.channel('club')
    for (const table of ['celebrations', 'messages', 'notifications', 'daily_checkins'])
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, soon)
    channel.subscribe()
    const seen = () => { if (document.visibilityState === 'visible') soon() }
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('online', soon)
    const often = setInterval(seen, 120_000)
    return () => { clearTimeout(wait); clearInterval(often); supabase.removeChannel(channel); document.removeEventListener('visibilitychange', seen); window.removeEventListener('online', soon) }
  }, [user, refresh])

  const call = useCallback(async <T,>(fn: string, args?: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(fn, args)
    if (error) {
      // P0001 is a message written for people; anything else is ours to translate
      say(error.code === 'P0001' ? error.message : error.code?.startsWith('23') || error.code?.startsWith('22') ? 'One of those values doesn’t fit. Check the numbers and try again.' : 'That didn’t save. Check your connection and try again.')
      return { data: null, failed: true }
    }
    return { data: data as T, failed: false }
  }, [say])

  const celebrate = useCallback((j: Joy[]) => setJoy(j), [])
  const value = useMemo(() => ({ session, ready, home, me: home?.me as Me, friend: home?.friend, tick, refresh, call, say, toast, joy, celebrate, offline }),
    [session, ready, home, tick, refresh, call, say, toast, joy, celebrate, offline])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** Reads a list and reads it again whenever something changes. `null` until the first answer. */
export function useRows<T>(load: () => PromiseLike<{ data: unknown; error: unknown }>, deps: unknown[] = []) {
  const { tick } = useClub()
  const [rows, setRows] = useState<T[] | null>(null)
  useEffect(() => {
    let live = true
    Promise.resolve(load()).then(({ data, error }) => { if (live && !error) setRows(data as T[]) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps])
  return rows
}
