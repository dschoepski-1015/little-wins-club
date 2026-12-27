'use client'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo } from 'react'
import { useClub } from '@/lib/club'
import { celebrationText } from '@/lib/words'
import { Art } from './Art'

/** Best news first. */
export const ORDER = ['together', 'all_goals', 'goal_completed', 'challenge', 'milestone', 'record', 'ring_closed', 'ring_progress', 'activity']

/** Petals, hearts and stars drifting down. Never blocks taps. */
export function Confetti({ count = 26 }: { count?: number }) {
  const still = useReducedMotion()
  const bits = useMemo(() => Array.from({ length: count }, (_, i) => ({
    x: Math.random() * 100, delay: Math.random() * 0.7, size: 14 + Math.random() * 14, turn: Math.random() * 360 - 180,
    drift: Math.random() * 90 - 45, art: ['heart', 'star', 'daisy', 'tulip'][i % 4], time: 2.4 + Math.random() * 1.4,
  })), [count])
  if (still) return null
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {bits.map((b, i) => (
        <motion.div key={i} className="absolute -top-8" style={{ left: `${b.x}%`, width: b.size }}
          initial={{ y: -20, opacity: 0, rotate: 0 }} animate={{ y: '105vh', x: b.drift, opacity: [0, 1, 1, 0], rotate: b.turn }} transition={{ duration: b.time, delay: b.delay, ease: 'easeIn' }}>
          <Art name={b.art} className="w-full" />
        </motion.div>
      ))}
    </div>
  )
}

export function chime() {
  try {
    const a = new AudioContext()
    ;[659, 784, 1047].forEach((f, i) => {
      const o = a.createOscillator(), g = a.createGain(), t = a.currentTime + i * 0.11
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7)
      o.connect(g).connect(a.destination); o.start(t); o.stop(t + 0.75)
    })
    setTimeout(() => a.close(), 1500)
  } catch { /* no sound on this device */ }
}

/** The small moment of joy after logging: a card at the top that leaves on its own. */
export function JoyCard() {
  const { joy, celebrate, home } = useClub()
  const prefs = home?.me.preferences
  const id = joy[0]?.id
  useEffect(() => {
    if (!id) return
    if (prefs?.sound) chime()
    if (prefs?.haptics !== false) navigator.vibrate?.([12, 60, 18])
    const t = setTimeout(() => celebrate([]), 6500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const sorted = [...joy].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  const top = sorted[0] && celebrationText(sorted[0], null)
  return (
    <>
      {top && prefs?.confetti !== false && <Confetti key={id} />}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center p-3 pt-[max(.75rem,env(safe-area-inset-top))]" role="status">
        <AnimatePresence>
          {top && (
            <motion.div key={id} initial={{ y: -120, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -120, opacity: 0 }} transition={{ type: 'spring', bounce: 0.35 }}
              className="card pointer-events-auto flex w-full max-w-md items-center gap-3 !p-3">
              <Art name={top.art} className="size-14" move />
              <div className="min-w-0 flex-1">
                <p className="font-hand text-lg font-bold leading-snug">{top.title}</p>
                {sorted.slice(1, 3).map(j => <p key={j.id} className="text-sm text-soft">{celebrationText(j, null).title}</p>)}
              </div>
              <button className="btn btn-quiet size-11 !p-0 text-xl" onClick={() => celebrate([])} aria-label="Close">×</button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  )
}
