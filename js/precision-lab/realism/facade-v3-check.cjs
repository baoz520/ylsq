const { chromium } = require('playwright')
const path = require('path')

;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').first().click()
    await page.waitForTimeout(3000)
  }
  await page.waitForTimeout(1500)

  const report = {}
  report.labels = await page.evaluate(() => document.querySelectorAll('.scene-label').length)
  report.canvas = await page.evaluate(() => !!document.querySelector('canvas'))
  await page.screenshot({ path: path.join(__dirname, 'facade-v3-campus.png') })

  // 放大观察立面细节（窗框、阳台、侧面空调）
  const box = await page.locator('canvas').first().boundingBox()
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, -900)
    await page.waitForTimeout(900)
    await page.screenshot({ path: path.join(__dirname, 'facade-v3-zoom.png') })
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(600)
  }

  // 点击空间树进入楼栋与楼层，检查新立面随楼层移动
  const building = page.locator('.tree-building').first()
  if (await building.count()) {
    await building.click()
    await page.waitForTimeout(1400)
    report.captionAfterBuilding = await page.evaluate(() =>
      (document.querySelector('.stage-caption, .caption')?.textContent || '').trim())
    await page.screenshot({ path: path.join(__dirname, 'facade-v3-building.png') })

    const floor = page.locator('.tree-floor, .floor-row').first()
    if (await floor.count()) {
      await floor.click()
      await page.waitForTimeout(1400)
      report.captionAfterFloor = await page.evaluate(() =>
        (document.querySelector('.stage-caption, .caption')?.textContent || '').trim())
      await page.screenshot({ path: path.join(__dirname, 'facade-v3-floor.png') })
    }
  }

  report.errors = errors.slice(0, 12)
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
})()
