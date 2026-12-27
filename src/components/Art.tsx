/** The club's own little illustrations. They serve as stickers, avatars, moods and decorations. */
const face = (x = 32, y = 34) => (
  <g fill="none" stroke="#43324f" strokeWidth="2" strokeLinecap="round">
    <path d={`M${x - 6} ${y}v.1M${x + 6} ${y}v.1`} strokeWidth="3.6" />
    <path d={`M${x - 3} ${y + 4}q3 3 6 0`} />
    <path d={`M${x - 10} ${y + 4}h.1M${x + 10} ${y + 4}h.1`} stroke="#f08fae" strokeWidth="4" />
  </g>
)
const petals = (n: number, r: number, d: number, fill: string) =>
  Array.from({ length: n }, (_, i) => <circle key={i} cx={32 + d * Math.cos((i / n) * 2 * Math.PI)} cy={32 + d * Math.sin((i / n) * 2 * Math.PI)} r={r} fill={fill} />)
const stem = <><path d="M32 40v20" stroke="#6c9a60" strokeWidth="4" strokeLinecap="round" /><path d="M32 56c-9 1-13-4-14-9 8-1 13 3 14 9ZM32 54c8 0 12-4 13-9-8 0-12 3-13 9Z" fill="#8fbb82" /></>

const ART: Record<string, { label: string; draw: React.ReactNode }> = {
  tulip: { label: 'Tulip', draw: <>{stem}<path d="M16 12c5 1 8 3 10 6 1-5 3-8 6-11 3 3 5 6 6 11 2-3 5-5 10-6 2 18-3 31-16 31S14 30 16 12Z" fill="#f39ab4" /><path d="M26 18c1-5 3-8 6-11 3 3 5 6 6 11-1 5-3 8-6 10-3-2-5-5-6-10Z" fill="#f8bccd" />{face(32, 31)}</> },
  daisy: { label: 'Daisy', draw: <>{petals(9, 9, 17, '#fff')}{petals(9, 7, 17, '#efe6ff')}<circle cx="32" cy="32" r="14" fill="#fbd45f" />{face(32, 30)}</> },
  heart: { label: 'Heart', draw: <><path d="M32 57C10 43 5 32 7 21 9 11 23 7 32 19 41 7 55 11 57 21c2 11-3 22-25 36Z" fill="#f28bab" /><path d="M14 22c1-5 5-7 9-6" stroke="#fbc6d5" strokeWidth="4" strokeLinecap="round" fill="none" />{face(32, 32)}</> },
  star: { label: 'Star', draw: <><path d="m32 5 8 17 18 2-13 13 3 19-16-9-16 9 3-19L6 24l18-2Z" fill="#fbd45f" stroke="#fbd45f" strokeWidth="5" strokeLinejoin="round" />{face(32, 31)}</> },
  sun: { label: 'Sunshine', draw: <>{Array.from({ length: 10 }, (_, i) => <path key={i} d="M32 4v7" stroke="#f7a978" strokeWidth="5" strokeLinecap="round" transform={`rotate(${i * 36} 32 32)`} />)}<circle cx="32" cy="32" r="17" fill="#ffcf6b" />{face(32, 30)}</> },
  moon: { label: 'Sleepy moon', draw: <><path d="M40 7a26 26 0 1 0 17 33A22 22 0 0 1 40 7Z" fill="#b9a1ea" /><path d="M18 34q3 3 6 0M31 37q3 3 6 0M25 43q2 2 4 0" stroke="#43324f" strokeWidth="2" strokeLinecap="round" fill="none" /><path d="m51 14 1.5 4 4 1.5-4 1.5-1.5 4-1.5-4-4-1.5 4-1.5Z" fill="#fbd45f" /></> },
  cloud: { label: 'Cloud', draw: <><path d="M17 50a12 12 0 0 1-1-24 16 16 0 0 1 30-3 13 13 0 0 1 2 27Z" fill="#cfdcf2" />{face(32, 35)}<path d="M20 55v3M32 56v4M44 55v3" stroke="#a9c1e6" strokeWidth="3" strokeLinecap="round" /></> },
  sprout: { label: 'Sprout', draw: <><path d="M32 40V22" stroke="#6c9a60" strokeWidth="4" strokeLinecap="round" /><path d="M32 24C20 25 13 19 12 8c12 0 19 5 20 16ZM32 22c0-9 6-15 18-15 0 11-7 16-18 15Z" fill="#8fbb82" /><path d="M14 38h36l-4 18a4 4 0 0 1-4 3H22a4 4 0 0 1-4-3Z" fill="#f7a978" /><path d="M12 35h40v7H12Z" fill="#ef9460" />{face(32, 48)}</> },
  bee: { label: 'Bumblebee', draw: <><ellipse cx="24" cy="19" rx="9" ry="12" fill="#d9e6f7" transform="rotate(-20 24 19)" /><ellipse cx="40" cy="19" rx="9" ry="12" fill="#e9f0fa" transform="rotate(20 40 19)" /><ellipse cx="32" cy="40" rx="22" ry="16" fill="#fbd45f" /><path d="M46 28c5 7 5 17 0 24M52 32c2 5 2 11 0 16" stroke="#43324f" strokeWidth="4" fill="none" />{face(27, 38)}</> },
  strawberry: { label: 'Strawberry', draw: <><path d="M32 59C16 51 9 36 12 25c3-9 14-8 20-5 6-3 17-4 20 5 3 11-4 26-20 34Z" fill="#f0708c" /><path d="M32 22c-8 2-13-1-16-6 6-1 10 0 13 2-1-5 0-8 3-12 3 4 4 7 3 12 3-2 7-3 13-2-3 5-8 8-16 6Z" fill="#7fae72" /><path d="M20 32v2M44 32v2M24 47v2M40 47v2M32 52v2" stroke="#ffe3a0" strokeWidth="2.5" strokeLinecap="round" />{face(32, 37)}</> },
  mushroom: { label: 'Mushroom', draw: <><path d="M22 34h20l2 18a6 6 0 0 1-6 6H26a6 6 0 0 1-6-6Z" fill="#fff1dc" /><path d="M6 34C7 16 18 7 32 7s25 9 26 27c-15 5-37 5-52 0Z" fill="#b498e8" /><circle cx="20" cy="22" r="5" fill="#f1eafd" /><circle cx="38" cy="16" r="4" fill="#f1eafd" /><circle cx="47" cy="27" r="4" fill="#f1eafd" />{face(32, 44)}</> },
  rainbow: { label: 'Rainbow', draw: <g fill="none" strokeWidth="6"><path d="M7 48a25 25 0 0 1 50 0" stroke="#f39ab4" /><path d="M13 48a19 19 0 0 1 38 0" stroke="#fbd45f" /><path d="M19 48a13 13 0 0 1 26 0" stroke="#8fbb82" /><path d="M25 48a7 7 0 0 1 14 0" stroke="#b498e8" /><g stroke="none" fill="#dfe8f7"><circle cx="9" cy="50" r="7" /><circle cx="18" cy="51" r="7" /><circle cx="55" cy="50" r="7" /><circle cx="46" cy="51" r="7" /></g></g> },
  tea: { label: 'Cup of tea', draw: <><path d="M46 30h6a7 7 0 0 1 0 15h-7" fill="none" stroke="#a9c1e6" strokeWidth="5" /><path d="M10 26h38v16a14 14 0 0 1-14 14H24a14 14 0 0 1-14-14Z" fill="#cfdcf2" /><path d="M20 19c-3-4 3-6 0-11M30 19c-3-4 3-6 0-11M40 19c-3-4 3-6 0-11" stroke="#d9c7b0" strokeWidth="3" strokeLinecap="round" fill="none" />{face(29, 38)}</> },
}
export const ART_NAMES = Object.keys(ART)
export const artLabel = (name: string) => ART[name]?.label ?? 'Sticker'

export function Art({ name, className = 'size-10', move, label }: { name: string; className?: string; move?: boolean; label?: string }) {
  const art = ART[name] ?? ART.heart
  return (
    <svg viewBox="0 0 64 64" className={`${className} shrink-0 ${move ? 'sway' : ''}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {art.draw}
    </svg>
  )
}
