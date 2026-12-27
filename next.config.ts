import type { NextConfig } from 'next'

const db = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
const key = process.env.NEXT_PUBLIC_SUPABASE_KEY ?? ''
// These values end up in the browser, so a secret key must never get this far.
if (key.startsWith('sb_secret_') || (key.startsWith('eyJ') && atob(key.split('.')[1]).includes('service_role')))
  throw new Error('NEXT_PUBLIC_SUPABASE_KEY is a secret key. Use the publishable key.')

const csp = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  `img-src 'self' blob: data: ${db}`, `connect-src 'self' ${db} ${db.replace(/^http/, 'ws')}`,
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join('; ')

const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    if (process.env.NODE_ENV !== 'production') return []
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Permissions-Policy', value: 'geolocation=(), microphone=(), camera=(self)' },
        { key: 'X-Robots-Tag', value: 'noindex' },
      ],
    }]
  },
}
export default config
