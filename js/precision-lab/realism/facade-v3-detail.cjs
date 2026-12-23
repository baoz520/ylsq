const { chromium } = require('playwright')
const path = require('path')

;(async () => {
  const b = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'],
  })
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } })
  const errs = []
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
  await p.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await p.waitForTimeout(800)
  if (await p.locator('input[name="password"]').count()) {
    await p.locator('input[name="password"]').fill('12345')
    await p.locator('button.login-submit').first().click()
    await p.waitForTimeout(3500)
  }
  const box = await p.locator('canvas').first().boundingBox()
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  await p.mouse.move(cx, cy)
  await p.mouse.wheel(0, -1400)
  await p.waitForTimeout(700)

  // 绕场观察不同朝向的立面
  for (const [name, dx] of [['front', -260], ['side', 420]]) {
    await p.mouse.move(cx, cy)
    await p.mouse.down()
    await p.mouse.move(cx + dx, cy, { steps: 18 })
    await p.mouse.up()
    await p.waitForTimeout(800)
    await p.screenshot({ path: path.join(__dirname, `facade-v3-${name}.png`) })
  }
  console.log(JSON.stringify({ errors: errs.slice(0, 10) }))
  await b.close()
})()
