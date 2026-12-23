const { chromium } = require('playwright')
const path = require('path')
;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').first().click()
    await page.waitForTimeout(2600)
  }
  const box = await page.locator('canvas').first().boundingBox()
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2
  await page.mouse.move(cx, cy)
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, -450); await page.waitForTimeout(120) }
  await page.waitForTimeout(1200)
  await page.screenshot({ path: path.join(__dirname, 'v31-closeup-zoom.png') })
  // 拖拽到花园区域
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx - 360, cy + 70, { steps: 20 })
  await page.mouse.up()
  await page.waitForTimeout(900)
  await page.screenshot({ path: path.join(__dirname, 'v31-closeup-garden.png') })

  const fps = await page.evaluate(() => new Promise((resolve) => {
    let n = 0, t0 = performance.now()
    const tick = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(tick); else resolve(Math.round(n / ((performance.now() - t0) / 1000))) }
    requestAnimationFrame(tick)
  }))
  console.log(JSON.stringify({ fps, errors }, null, 2))
  await browser.close()
})().catch(e => { console.error(e); process.exit(1) })
