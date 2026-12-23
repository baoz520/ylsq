const { chromium } = require('playwright')

;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').first().click()
    await page.waitForTimeout(2500)
  }
  await page.waitForTimeout(1500)
  const snap = () => page.evaluate(() => window.__YLSQ_DEBUG__?.snapshot?.() || null)
  const base = await snap()
  const rounds = []
  const anomalies = []
  const treeRow = page.locator('.tree-building .tree-row').first()
  for (let i = 1; i <= 10; i++) {
    const f = page.locator('.floor-row').first()
    if (await f.count()) { await f.click(); await page.waitForTimeout(320) }
    else if (await treeRow.count()) {
      await treeRow.click(); await page.waitForTimeout(320)
      const f2 = page.locator('.floor-row').first()
      if (await f2.count()) { await f2.click(); await page.waitForTimeout(320) }
    }
    const inFloor = await snap()
    const reset = page.locator('.reset-btn')
    if (await reset.count()) { await reset.click(); await page.waitForTimeout(320) }
    const back = await snap()
    rounds.push({
      i,
      inFloor: { meshes: inFloor.meshes, vehicles: inFloor.vehicles.length, trees: inFloor.trees.length },
      back: { meshes: back.meshes, vehicles: back.vehicles.length, trees: back.trees.length, conflicts: back.conflicts.length },
    })
    if (back.vehicles.length !== base.vehicles.length) anomalies.push(`round ${i}: 车辆数变化 ${back.vehicles.length}`)
    if (back.trees.length !== base.trees.length) anomalies.push(`round ${i}: 树木数变化 ${back.trees.length}`)
    if (back.conflicts.length) anomalies.push(`round ${i}: 空间冲突 ${back.conflicts.length}`)
  }
  await browser.close()
  const report = {
    baseline: { meshes: base.meshes, vehicles: base.vehicles.length, trees: base.trees.length },
    rounds, anomalies,
    resourceDrift: { meshesFirst: rounds[0].back.meshes, meshesLast: rounds[9].back.meshes },
    errors,
  }
  require('fs').writeFileSync(require('path').join(__dirname, 'v312-switch.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
})().catch((e) => { console.error('FATAL', e); process.exit(1) })
