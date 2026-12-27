import type { MetadataRoute } from 'next'

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'The Little Wins Club', short_name: 'Little Wins', description: 'Two best friends, cheering each other on.',
    start_url: '/', display: 'standalone', background_color: '#fff7ea', theme_color: '#efe5fb',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
