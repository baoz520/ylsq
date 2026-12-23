const { chromium } = require('playwright')
const path = require('path')

const OUT = __dirname
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) })
const snap = (page) => page.evaluate(() => window.__YLSQ_DEBUG__?.snapshot?.() || null)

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
  await page.waitForTimeout(1800)

  const report = { baseline: await snap(page), rounds: [], screenshots: [] }
  const take = async (name) => { await shot(page, name); report.screenshots.push(name) }

  // ── 01/02/03 楼层剖切与恢复 ──
  const floor = page.locator('.floor-row').first()
  if (await floor.count()) {
    await floor.click()
    await page.waitForTimeout(1600)
  }
  report.floorView = await snap(page)
  await take('v311-01-floor-no-columns.png')

  // 展开楼层（选楼栋但未选楼层）观察分层角柱同步
  const treeRow = page.locator('.tree-building .tree-row').first()
  if (await treeRow.count() && await page.locator('.floor-row').count() === 0) {
    await treeRow.click(); await page.waitForTimeout(900)
  }
  await take('v311-02-floor-separation.png')

  const reset = page.locator('.reset-btn')
  if (await reset.count()) { await reset.click(); await page.waitForTimeout(1500) }
  report.restored = await snap(page)
  await take('v311-03-building-restored.png')

  // ── 04~08 园区近景 ──
  const box = await page.locator('canvas').first().boundingBox()
  if (box) {
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2
    await page.mouse.move(cx, cy)
    await page.mouse.wheel(0, -620)
    await page.waitForTimeout(800)
    await take('v311-04-feet-on-ground.png')
    await page.mouse.down(); await page.mouse.move(cx - 260, cy + 30, { steps: 16 }); await page.mouse.up()
    await page.waitForTimeout(700)
    await take('v311-05-walking-side.png')
    await page.mouse.down(); await page.mouse.move(cx - 150, cy - 100, { steps: 14 }); await page.mouse.up()
    await page.waitForTimeout(700)
    await take('v311-06-seated-bench.png')
    await page.mouse.down(); await page.mouse.move(cx + 220, cy + 60, { steps: 14 }); await page.mouse.up()
    await page.waitForTimeout(700)
    await take('v311-07-wheelchair-ground.png')
    await page.mouse.down(); await page.mouse.move(cx + 180, cy - 60, { steps: 14 }); await page.mouse.up()
    await page.waitForTimeout(700)
    await take('v311-08-pond-flowerbeds.png')
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(600)
  }

  // ── 09/10 室内 ──
  if (await page.locator('.floor-row').count() === 0 && await treeRow.count()) {
    await treeRow.click(); await page.waitForTimeout(700)
  }
  const fl = page.locator('.floor-row').first()
  if (await fl.count()) { await fl.click(); await page.waitForTimeout(1200) }
  const chip = page.locator('.room-chip').first()
  if (await chip.count()) { await chip.click(); await page.waitForTimeout(700) }
  const b2 = await page.locator('canvas').first().boundingBox()
  if (b2) { await page.mouse.dblclick(b2.x + b2.width * 0.5, b2.y + b2.height * 0.55); await page.waitForTimeout(1400) }
  report.roomView = await page.evaluate(() => !!document.querySelector('.rv-3d canvas'))
  if (report.roomView) {
    await take('v311-09-nursing-bed-position.png')
    const leisure = page.getByRole('button', { name: '休闲区视角' })
    if (await leisure.count()) { await leisure.click(); await page.waitForTimeout(1000) }
    await take('v311-10-furniture-layout.png')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
    const close = page.locator('.rv-close')
    if (await close.count()) { await close.click(); await page.waitForTimeout(700) }
  }

  // ── 11 冲突检测报告（调试模式）──
  await page.evaluate(() => window.__YLSQ_DEBUG__?.enable?.())
  await page.waitForTimeout(900)
  report.debugSnapshot = await snap(page)
  await take('v311-11-conflict-report.png')
  await page.evaluate(() => window.__YLSQ_DEBUG__?.disable?.())

  // ── 20 轮场景切换压力测试 ──
  const anomalies = []
  const summary = (s) => ({
    meshes: s?.meshes, instances: s?.instances,
    maxFloorOffset: s?.maxFloorOffset, floorOffsets: s?.floorOffsets?.length,
    tallColumns: s?.tallColumns?.length, conflicts: s?.conflicts?.length,
    exteriorVisible: s?.exteriorVisible, seatedVisible: s?.seatedVisible,
    offGround: (s?.people || []).filter(p => p.offGround !== null && Math.abs(p.offGround) > 0.6).length,
    floor: s?.selectedFloor,
  })
  for (let i = 1; i <= 20; i++) {
    const f = page.locator('.floor-row').first()
    if (await f.count()) { await f.click(); await page.waitForTimeout(320) }
    else if (await treeRow.count()) { await treeRow.click(); await page.waitForTimeout(320); const f2 = page.locator('.floor-row').first(); if (await f2.count()) { await f2.click(); await page.waitForTimeout(320) } }
    const inFloor = await snap(page)
    const r = page.locator('.reset-btn')
    if (await r.count()) { await r.click(); await page.waitForTimeout(320) }
    const back = await snap(page)
    const a = summary(inFloor), b = summary(back)
    report.rounds.push({ i, inFloor: a, back: b })
    if (a.tallColumns || b.tallColumns) anomalies.push(`round ${i}: 通高柱残留`)
    if (a.floorOffsets || b.floorOffsets) anomalies.push(`round ${i}: 楼层高度累加`)
    if (a.conflicts || b.conflicts) anomalies.push(`round ${i}: 空间冲突`)
    if (a.offGround || b.offGround) anomalies.push(`round ${i}: 人物离地 ${a.offGround}/${b.offGround}`)
    if (b.maxFloorOffset > 0.6) anomalies.push(`round ${i}: 返回园区后楼层未复位 ${b.maxFloorOffset}`)
    if (b.exteriorVisible !== report.baseline?.exteriorVisible) anomalies.push(`round ${i}: exterior 未恢复 ${b.exteriorVisible}`)
  }
  report.anomalies = anomalies
  const first = report.rounds[0], last = report.rounds[19]
  report.resourceDrift = {
    meshesFirst: first?.back.meshes, meshesLast: last?.back.meshes,
    instancesFirst: first?.back.instances, instancesLast: last?.back.instances,
  }

  report.final = await snap(page)
  report.errors = errors.slice(0, 20)
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
})().catch((e) => { console.error('FATAL', e); process.exit(1) })
