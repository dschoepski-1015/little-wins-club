// Walks through the app as two people on two phones, against a local Supabase.
//   npm run build && npm start      (with .env.local pointing at the local stack)
//   INVITE=<unused invitation code> npm run test:app
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const { chromium, devices } = createRequire(import.meta.url)('playwright')

const base = process.env.BASE_URL ?? 'http://localhost:3000', shots = process.env.SHOTS
const browser = await chromium.launch()
const problems = []
async function phone(name) {
  const c = await browser.newContext({ ...devices['iPhone 14'], defaultBrowserType: undefined, timezoneId: 'America/Chicago', acceptDownloads: true })
  const p = await c.newPage()
  p.setDefaultTimeout(9000)
  p.on('pageerror', e => problems.push(`${name}: ${e.message}`))
  p.on('console', m => { if (m.type() === 'error' && !/favicon|400 \(|403 \(/.test(m.text())) problems.push(`${name}: ${m.text()}`) })
  return p
}
let n = 0
const shot = async (p, name) => { if (shots) { await p.waitForTimeout(1300); await p.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true }) } }
const step = async (name, fn) => { try { await fn(); console.log('  ok ', name) } catch (e) { console.log('FAIL ', name, '\n', e.message.slice(0, 700)); if (shots) for (const [k, p] of [['a', a], ['b', b]]) await p.screenshot({ path: `${shots}/fail-${k}.png` }).catch(() => {}); await browser.close(); process.exit(1) } }
const a = await phone('Ana'), b = await phone('Bea')
const click = (p, name, exact = false) => p.getByRole('button', { name, exact }).first().click()
const go = (p, name) => p.getByRole('navigation').getByRole('link', { name }).click()
const join = async (p, link, name) => {
  await p.goto(link); await p.getByLabel('Your name').fill(name); await p.getByLabel('Email').fill(`${name.toLowerCase()}@club.test`); await p.getByLabel('Password').fill('little wins 1'); await click(p, 'Join the club')
  await p.getByText('You’re in!').waitFor(); await p.locator('.select-all').waitFor()
}
let recovery, invite

await step('the front door, and a used-up invitation', async () => { await a.goto(base); await a.getByText('This is a private club for two').waitFor(); await shot(a, 'welcome'); await a.goto(`${base}/join#nope`); await a.getByText('This invitation has been used').waitFor() })
await step('Ana joins with the first invitation', async () => { await a.goto('about:blank'); await join(a, `${base}/join#${process.env.INVITE}`, 'Ana'); recovery = await a.locator('.select-all').textContent(); await shot(a, 'joined'); await click(a, 'I saved it') })
await step('sets three rings and an extra goal', async () => {
  await click(a, 'Add my first ring'); await a.getByLabel('Target').fill('100'); await shot(a, 'goal-editor'); await click(a, 'Save goal'); await a.getByText('0 of 100 minutes').waitFor()
  await click(a, 'Add ring 2'); await a.getByLabel('What are you counting?').selectOption('gym_sessions'); await click(a, 'Peach'); await click(a, 'Save goal'); await a.getByText('0 of 3 sessions').waitFor()
  await click(a, 'Add ring 3'); await a.getByLabel('What are you counting?').selectOption('steps'); await click(a, 'Save goal'); await a.getByText('0 of 5 days this week').waitFor()
  await click(a, 'Add a goal'); await a.getByLabel('What are you counting?').selectOption('custom'); await a.getByLabel(/^Name/).fill('Stretching'); await click(a, 'Pink'); await click(a, 'Save goal'); await a.getByRole('heading', { name: 'Stretching' }).waitFor()
  await a.getByRole('button', { name: 'Add', exact: true }).click(); await a.getByText('33%').first().waitFor()
})
await step('logs a workout with a photo, and the rings move', async () => {
  await go(a, 'Check in'); await click(a, 'Strength'); await a.getByRole('button', { name: '45', exact: true }).click(); await click(a, 'Add steps, a note'); await a.getByLabel('Note').fill('Secret squat notes')
  await a.getByLabel('Photo').setInputFiles('public/icon-512.png'); await click(a, 'Add this little win'); await a.getByText('milestone').first().waitFor(); await shot(a, 'check-in')
  await a.getByRole('spinbutton', { name: 'Steps' }).fill('8200'); await a.getByRole('button', { name: 'Save', exact: true }).click(); await a.getByText('8,200 steps').waitFor()
  await go(a, 'My wins'); await a.getByText('45 of 100 minutes').waitFor(); await a.getByText('1 of 3 sessions').waitFor(); await a.getByText('1 of 5 days this week').waitFor(); await a.waitForTimeout(6000); await shot(a, 'my-wins')
})
await step('a second identical entry asks first', async () => {
  await go(a, 'Check in'); await click(a, 'Strength'); await click(a, 'Add this little win'); await a.getByText('Is this the same one?').waitFor(); await click(a, 'Same one, skip it')
})
await step('Ana invites Bea, who joins and sets a goal', async () => {
  await a.getByRole('link', { name: 'Your profile and settings' }).click(); await click(a, 'Make an invitation'); invite = await a.locator('#invite .select-all').textContent(); await shot(a, 'settings')
  await join(b, invite, 'Bea'); await click(b, 'I saved it'); await click(b, 'Add my first ring'); await b.getByLabel('What are you counting?').selectOption('active_days'); await click(b, 'Save goal'); await b.getByText('0 of 4 days').waitFor()
})
await step('Bea sees percentages, never details', async () => {
  await go(b, 'Home'); await b.getByRole('heading', { name: 'Ana' }).waitFor(); await b.getByText('45%').first().waitFor(); await b.getByText('Ana reached a milestone').first().waitFor(); await shot(b, 'home')
  assert.doesNotMatch(await b.locator('body').innerText(), /Secret|squat|8,200|45 min/)
})
await step('Bea sends a boost; it reaches Ana live, sealed until opened', async () => {
  await go(a, 'A little love'); await a.getByRole('heading', { name: 'The Boost Jar' }).waitFor()
  await click(b, 'Send Ana a boost'); await shot(b, 'boost'); await click(b, 'YOU DID THE THING!'); await b.getByText('On its way to Ana').waitFor()
  await a.getByText('A note is waiting for you').waitFor(); assert.doesNotMatch(await a.locator('body').innerText(), /YOU DID THE THING/); await shot(a, 'love')
  await click(a, 'Open note 1'); await a.getByText('YOU DID THE THING!').first().waitFor(); await shot(a, 'opened'); await click(a, 'Send a sticker'); await click(a, 'Send Rainbow'); await a.getByText('On its way to Bea').waitFor()
})
await step('the jar hands out a note to personalise', async () => { await click(a, 'Send a little love', true); await click(a, 'Make it yours'); await a.getByLabel('Your note').fill('You, me, stretchy pants.'); await click(a, 'Send it'); await a.getByText('drew a note from the Boost Jar').waitFor() })
await step('a daily hello and a challenge', async () => {
  await go(b, 'Home'); await b.getByRole('radio', { name: 'Sunny' }).click(); await b.getByLabel('A few words').fill('Slept great'); await click(b, 'Say hi'); await b.getByText('“Slept great”').waitFor()
  await click(b, 'Start one'); await b.getByText('Reach all our own goals').waitFor(); await shot(b, 'challenge-ideas'); await b.getByRole('button', { name: /Reach all our own goals/ }).click(); await click(b, 'Next week'); await b.getByLabel('Note (optional)').fill('Loser buys tea'); await shot(b, 'challenge-goals'); await click(b, 'Start challenge'); await b.getByText(/^Starts Sunday/).waitFor()
  await click(b, 'Start one'); await click(b, 'Make our own'); await b.getByLabel('What are you counting?').selectOption('walks'); await click(b, 'Same target each'); await click(b, 'This week'); await shot(b, 'challenge-form'); await click(b, 'Start challenge'); await b.getByText('3 walks each').waitFor(); await shot(b, 'challenges'); await b.getByText('Waiting for Ana').first().waitFor(); await go(a, 'Home'); await a.getByText('“Slept great”').waitFor(); await a.getByRole('button', { name: 'Join in' }).first().click(); await a.getByText('Bea is in').waitFor(); await a.waitForTimeout(5500); await shot(a, 'home-both')
})
await step('Bea logs, and Ana hears about it without details', async () => { await go(b, 'Check in'); await click(b, 'Walking'); await click(b, 'Add this little win'); await b.getByText('Both of you showed up').waitFor(); await a.getByText('Both of you showed up').first().waitFor(); assert.doesNotMatch(await a.locator('body').innerText(), /Walking/) })
await step('sharing one entry on purpose, without the note', async () => {
  await go(a, 'Check in'); await a.getByRole('button', { name: /Strength Sun|Strength .*gym/ }).click(); await click(a, 'Share…'); await a.getByText('Include my photo').click(); await click(a, 'Share it'); await a.getByText('Shared with Bea.').waitFor()
  await b.goto(base); await b.getByText('Ana: Strength').waitFor(); await b.getByAltText('Shared workout photo').waitFor(); assert.doesNotMatch(await b.locator('body').innerText(), /Secret/)
})
await step('memories, and both recap cards as pictures', async () => {
  await go(a, 'Memories'); await a.getByText('Your garden').waitFor(); await shot(a, 'memories'); await a.getByRole('tab', { name: 'Monthly recap' }).click(); await a.getByText('My month so far').waitFor(); await shot(a, 'recap')
  await a.evaluate(() => { navigator.canShare = undefined })
  for (const k of ['Save my recap card', 'Save our recap card']) { const [d] = await Promise.all([a.waitForEvent('download'), click(a, k)]); if (shots) await d.saveAs(`${shots}/${d.suggestedFilename()}`) }
})
await step('an Apple Health style import, twice', async () => {
  await b.goto(`${base}/settings`); await click(b, 'Set up with Shortcuts'); await b.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  const copied = async name => { await click(b, name); return b.evaluate(() => navigator.clipboard.readText()) }
  assert.equal(await copied('Copy web address'), `${base}/api/health/import`); assert.equal(await copied('Copy header name'), 'Authorization')
  const auth = await copied('Copy header value'); assert.match(auth, /^Bearer lw_[0-9a-f]{48}$/); assert.ok(!(await b.locator('#health').innerText()).includes(auth.slice(7)), 'the key stays off the screen'); await shot(b, 'health')
  const send = (body, value = auth) => fetch(`${base}/api/health/import`, { method: 'POST', headers: { Authorization: value }, body: JSON.stringify(body) }).then(r => r.json())
  assert.equal((await send({ steps: '9,001.0' })).added, 1); assert.equal((await send({ steps: 9001 })).unchanged, 1); assert.equal((await send({ steps: 9001 }, auth.slice(7))).unchanged, 1); assert.equal((await send({ steps: 9001 }, `Bearer ${auth}`)).unchanged, 1); assert.equal((await send({ steps: 9001 }, 'Bearer')).ok, false); assert.equal((await send({ steps: '' })).ok, false); assert.equal((await fetch(`${base}/api/health/import`, { method: 'POST', body: '{}' })).status, 401)
  await b.reload(); await b.getByText('1 added').waitFor()
})
await step('forgotten password, back in with the recovery code', async () => {
  await a.getByRole('link', { name: 'Your profile and settings' }).click(); await click(a, 'Sign out'); await a.getByRole('link', { name: 'Forgot your password?' }).click(); await a.getByText('Get back in').waitFor(); await a.getByLabel('Email').fill('ana@club.test'); await a.getByLabel('Recovery code').fill(recovery); await a.getByLabel('New password').fill('brand new pass 2'); await click(a, 'Save new password'); await a.getByText('All set').waitFor()
  await a.getByRole('link', { name: 'Sign in' }).click(); await a.getByText('This is a private club').waitFor(); await a.getByLabel('Email').fill('ana@club.test'); await a.getByLabel('Password').fill('little wins 1'); await click(a, 'Sign in'); await a.getByText('don’t match').waitFor(); await a.getByLabel('Password').fill('brand new pass 2'); await click(a, 'Sign in'); await a.getByText('Our week').waitFor()
})
await step('nothing spills off a small phone', async () => {
  await a.setViewportSize({ width: 340, height: 700 })
  for (const path of ['/', '/wins', '/check-in', '/love', '/memories', '/settings']) { await a.goto(base + path); await a.locator('main h1, main h2').first().waitFor(); assert.ok(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path) }
})
if (shots) { const w = await (await browser.newContext({ storageState: await a.context().storageState(), viewport: { width: 1280, height: 900 }, timezoneId: 'America/Chicago' })).newPage(); for (const [path, name] of [['/', 'wide-home'], ['/wins', 'wide-wins'], ['/love', 'wide-love']]) { await w.goto(base + path); await w.waitForTimeout(2200); await w.screenshot({ path: `${shots}/${name}.png` }) } }
await browser.close()
console.log(problems.length ? `\nConsole problems:\n${[...new Set(problems)].join('\n')}` : '\nNo console problems.')
process.exit(problems.length ? 1 : 0)
