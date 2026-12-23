const { chromium } = require('playwright')
const path = require('path')
const OUT = __dirname
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) })

;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').first().click()
    await page.waitForTimeout(3000)
  }
  await page.waitForTimeout(1600)

  const s = await page.evaluate(() => window.__YLSQ_DEBUG__.snapshot())
  await page.evaluate(() => window.__YLSQ_DEBUG__.enable())
  await page.waitForTimeout(500)

  const focus = async (x, y, z, d = 6) => {
    await page.evaluate(([a, b, c, e]) => window.__YLSQ_DEBUG__.focus(a, b, c, e), [x, y, z, d])
    await page.waitForTimeout(900)
  }
  const report = { people: s.people, shots: [] }
  const take = async (name) => { await shot(page, name); report.shots.push(name) }

  const walkers = s.people.filter(p => p.walking)
  const standing = s.people.filter(p => !p.walking && !p.seatAnchorId)
  const seated = s.people.filter(p => p.seatAnchorId)

  // 04 脚底接触地面（站立人物）
  if (standing.length) {
    const p = standing[0]
    await focus(p.x, p.y + 0.8, p.z, 5)
    await take('v311-04b-feet-contact-debug.png')
  }
  // 05 道路行走侧视 + 路径辅助线
  if (walkers.length) {
    const p = walkers[2] || walkers[0]
    await focus(p.x, p.y + 0.8, p.z, 8)
    await take('v311-05b-walk-path-debug.png')
  }
  // 06 长椅坐姿接触
  if (seated.length > 1) {
    const p = seated[1]
    await focus(p.x, p.y + 0.5, p.z, 5)
    await take('v311-06b-bench-contact-debug.png')
  }
  // 07 轮椅轮子与地面接触
  if (seated.length) {
    const p = seated[0]
    await focus(p.x, p.y + 0.5, p.z, 5)
    await take('v311-07b-wheelchair-contact-debug.png')
  }
  // 08 水池及花坛周边
  await focus(8.5, 0.5, 38.5, 16)
  await take('v311-08b-pond-area-debug.png')

  report.errors = errors
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
})().catch(e => { console.error('FATAL', e); process.exit(1) })
