const { chromium } = require('playwright')
const path = require('path')

const OUT = __dirname
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) })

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
  await page.waitForTimeout(1600)

  const report = {}
  report.canvas = await page.evaluate(() => !!document.querySelector('canvas'))
  report.campusLabels = await page.evaluate(() => document.querySelectorAll('.scene-label').length)

  // 01 园区景观总览
  await shot(page, 'v31-01-campus.png')

  // 02/03/04/05/06：园区近景（滚轮放大 + 平移视角）
  const box = await page.locator('canvas').first().boundingBox()
  if (box) {
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.wheel(0, -700)
    await page.waitForTimeout(900)
    await shot(page, 'v31-02-trees-close.png')
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx - 240, cy + 40, { steps: 18 })
    await page.mouse.up()
    await page.waitForTimeout(900)
    await shot(page, 'v31-03-people-close.png')
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx - 180, cy - 90, { steps: 14 })
    await page.mouse.up()
    await page.waitForTimeout(700)
    await shot(page, 'v31-04-walking.png')
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 260, cy + 30, { steps: 16 })
    await page.mouse.up()
    await page.waitForTimeout(700)
    await shot(page, 'v31-05-pergola.png')
    await page.mouse.wheel(0, 220)
    await page.waitForTimeout(600)
    await shot(page, 'v31-06-caregiver.png')
    await page.mouse.wheel(0, 480)
    await page.waitForTimeout(600)
  }

  // 进入 A 座楼层剖切（首栋默认已展开），检查标签三级展示
  const floor = page.locator('.floor-row').first()
  if (await floor.count()) {
    await floor.click()
    await page.waitForTimeout(1400)
  }
  report.floorMarkers = await page.evaluate(() => document.querySelectorAll('.room-info.room-marker').length)
  report.markerCompact = await page.evaluate(() => {
    const el = document.querySelector('.room-info.room-marker')
    return el ? { text: el.textContent.trim().slice(0, 40), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) } : null
  })
  // 11 楼层精简标签
  await shot(page, 'v31-11-labels.png')

  if (report.floorMarkers) {
    const first = page.locator('.room-info.room-marker').first()
    await first.hover()
    await page.waitForTimeout(400)
    report.markerHover = await page.evaluate(() => {
      const el = document.querySelector('.room-info.room-marker.expanded')
      return el ? { text: el.textContent.trim().slice(0, 80), h: Math.round(el.getBoundingClientRect().height) } : null
    })
    await shot(page, 'v31-11b-labels-hover.png')
  }

  // 07 室内房间总览：点击房间 chip 选中，再在 3D 中双击房间进入
  const roomChip = page.locator('.room-chip').first()
  if (await roomChip.count()) {
    await roomChip.click()
    await page.waitForTimeout(800)
  }
  // 通过 canvas 中心双击进入房间视图（剖切态下房间位于画面中央）
  if (box) {
    await page.mouse.dblclick(box.x + box.width * 0.5, box.y + box.height * 0.55)
    await page.waitForTimeout(1200)
  }
  report.roomView = await page.evaluate(() => !!document.querySelector('.rv-3d canvas'))
  if (report.roomView) {
    await shot(page, 'v31-07-room-overview.png')

    // 08 护理床近景
    const bedBtn = page.getByRole('button', { name: '床位视角' })
    if (await bedBtn.count()) { await bedBtn.click(); await page.waitForTimeout(1200) }
    await shot(page, 'v31-08-bed-close.png')

    // 09 家具及生活用品细节
    const leisureBtn = page.getByRole('button', { name: '休闲区视角' })
    if (await leisureBtn.count()) { await leisureBtn.click(); await page.waitForTimeout(1200) }
    await shot(page, 'v31-09-furniture-detail.png')

    // 10 第一人称室内视角
    const walkBtn = page.getByRole('button', { name: '进入房间' })
    if (await walkBtn.count()) { await walkBtn.click(); await page.waitForTimeout(700) }
    await shot(page, 'v31-10-walk-mode.png')
    report.walkHint = await page.evaluate(() => (document.querySelector('.rv-walk-hint')?.textContent || '').trim())
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(500)
    await page.keyboard.up('KeyW')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1000)
    report.afterEsc = await page.evaluate(() => !!document.querySelector('.rv-viewbar button.active'))

    // 12 室内设备详情：点击画布中的传感器热点（通过 detail 状态判断）
    const devBtn = page.getByRole('button', { name: '设备视角' })
    if (await devBtn.count()) { await devBtn.click(); await page.waitForTimeout(1200) }
    await shot(page, 'v31-12-device-view.png')
  }

  // 13 改造前后对比：园区全景（与 facade-v3-campus.png 对照）
  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1800)
  await shot(page, 'v31-13-before-after.png')

  report.errors = errors.slice(0, 16)
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
})().catch((e) => { console.error('FATAL', e); process.exit(1) })
