'use client'
import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import type { Color } from '@/lib/types'
import { COLORS } from '@/lib/words'

export interface Ring { name: string; color: Color; percentage: number }

/** Up to three rings, outermost first. Past 100% a second, darker lap begins. */
export function Rings({ rings, className = 'w-40', children, label }: { rings: Ring[]; className?: string; children?: ReactNode; label?: string }) {
  const width = 15, gap = 3
  const text = label ?? (rings.length ? rings.map(r => `${r.name}: ${Math.round(r.percentage)}%`).join(', ') : 'No rings yet')
  return (
    <div className={`relative aspect-square ${className}`}>
      <svg viewBox="0 0 140 140" className="size-full -rotate-90" role="img" aria-label={text}>
        {[0, 1, 2].map(i => {
          const r = rings[i]
          const radius = 70 - width / 2 - 1 - i * (width + gap)
          if (!r) return <circle key={i} cx="70" cy="70" r={radius} fill="none" stroke="#eadfce" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round" />
          const c = COLORS[r.color] ?? COLORS.lavender
          const first = Math.min(r.percentage, 100) / 100, second = Math.min(Math.max(r.percentage - 100, 0), 100) / 100
          return (
            <g key={i} fill="none" strokeWidth={width} strokeLinecap="round">
              <circle cx="70" cy="70" r={radius} stroke={c.soft} />
              {first > 0 && <motion.circle cx="70" cy="70" r={radius} stroke={c.deep} initial={{ pathLength: 0 }} animate={{ pathLength: first }} transition={{ duration: 1, delay: i * 0.12, ease: [0.3, 0.8, 0.3, 1] }} />}
              {second > 0 && <motion.circle cx="70" cy="70" r={radius} stroke={`color-mix(in oklab, ${c.deep}, #43324f 38%)`} strokeWidth={width - 5} initial={{ pathLength: 0 }} animate={{ pathLength: second }} transition={{ duration: 0.8, delay: 0.9 + i * 0.12 }} />}
            </g>
          )
        })}
      </svg>
      {children && <div className="absolute inset-0 grid place-items-center">{children}</div>}
    </div>
  )
}

export function Bar({ percentage, color, label }: { percentage: number; color: Color; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.min(100, Math.round(percentage))} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${Math.round(percentage)}%`}
      className="h-3 overflow-hidden rounded-full" style={{ background: COLORS[color].soft }}>
      <motion.div className="h-full rounded-full" style={{ background: COLORS[color].deep }} initial={{ width: 0 }} animate={{ width: `${Math.min(percentage, 100)}%` }} transition={{ duration: 0.8 }} />
    </div>
  )
}
