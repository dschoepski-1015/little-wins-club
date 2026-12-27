// Sends waiting notifications to people's devices. Only the database calls this, with a shared secret.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

Deno.serve(async req => {
  let { data: config } = await admin.rpc('push_config')
  if (!config || req.headers.get('x-push-secret') !== config.push_secret) return new Response('no', { status: 403 })
  if (!config.vapid_public) {
    const keys = webpush.generateVAPIDKeys()
    ;({ data: config } = await admin.rpc('push_config', { p_public: keys.publicKey, p_private: keys.privateKey }))
  }
  webpush.setVapidDetails(config.site_url ?? 'https://example.com', config.vapid_public, config.vapid_private)
  const { data: batch } = await admin.rpc('take_pushes')
  let sent = 0, failed = 0
  await Promise.all((batch ?? []).map(async (n: Record<string, string>) => {
    try {
      await webpush.sendNotification({ endpoint: n.endpoint, keys: { p256dh: n.p256dh, auth: n.auth } },
        JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.tag }), { TTL: 7200, timeout: 10000 })
      sent++
    } catch (e) {
      failed++
      const status = (e as { statusCode?: number }).statusCode
      console.error('push failed', status ?? (e as Error).message)
      // the device unsubscribed or was wiped
      if (status === 404 || status === 410) await admin.from('push_subscriptions').delete().eq('endpoint', n.endpoint)
    }
  }))
  return Response.json({ sent, failed })
})
