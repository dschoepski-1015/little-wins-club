import { ART_NAMES } from '@/components/Art'

export interface RecapCard { title: string; subtitle: string; stats: [string, string][]; footer: string; art: string[] }

/** Draws the recap as a 1080 × 1350 picture. The drawings are read from the page, so it needs no downloads. */
export async function drawRecap(r: RecapCard, source: HTMLElement): Promise<Blob> {
  const W = 1080, H = 1350
  await Promise.all(['800 80px "Shantell Sans Variable"', '700 40px "Nunito Variable"'].map(f => document.fonts.load(f)))
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')!
  const bg = g.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#e6dcfa'); bg.addColorStop(0.5, '#fff1e2'); bg.addColorStop(1, '#fcdbe5')
  g.fillStyle = bg; g.fillRect(0, 0, W, H)
  g.fillStyle = '#fffdf8'; g.shadowColor = '#7a5c3e44'; g.shadowBlur = 50; g.shadowOffsetY = 18
  g.beginPath(); g.roundRect(70, 90, W - 140, H - 180, 56); g.fill(); g.shadowColor = 'transparent'
  g.textAlign = 'center'; g.fillStyle = '#43324f'
  const text = (s: string, x: number, y: number, size: number, max: number, font = 'Shantell Sans Variable', weight = 800) => {
    do g.font = `${weight} ${size}px "${font}", sans-serif`; while (g.measureText(s).width > max && (size -= 2) > 18)
    g.fillText(s, x, y)
  }
  const svgs = [...source.querySelectorAll<SVGSVGElement>('svg[data-recap]')]
  for (const [i, el] of svgs.slice(0, 3).entries()) {
    const copy = el.cloneNode(true) as SVGSVGElement
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', '300'); copy.setAttribute('height', '300')
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy))
    await img.decode()
    const s = i === 1 ? 190 : 140; g.drawImage(img, [250, 445, 690][i], i === 1 ? 135 : 175, s, s)
  }
  text(r.title, W / 2, 420, 84, 820)
  g.fillStyle = '#6f5e7a'; text(r.subtitle, W / 2, 482, 40, 820, 'Nunito Variable', 600)
  const tones = ['#e6dcfa', '#ffe0cd', '#dcead4', '#fbecbd', '#fcdbe5', '#e6dcfa']
  r.stats.slice(0, 6).forEach(([n, l], i) => {
    const x = 125 + (i % 2) * 425, y = 545 + Math.floor(i / 2) * 200
    g.fillStyle = tones[i]; g.beginPath(); g.roundRect(x, y, 405, 178, 36); g.fill()
    g.fillStyle = '#43324f'; text(n, x + 202, y + 88, 66, 365); text(l, x + 202, y + 138, 31, 365, 'Nunito Variable', 700)
  })
  text(r.footer, W / 2, 1200, 38, 820, 'Shantell Sans Variable', 700)
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The picture didn’t work.'))), 'image/png'))
}
export const recapArt = (month: number) => [0, 4, 9].map(n => ART_NAMES[(month + n) % ART_NAMES.length])
