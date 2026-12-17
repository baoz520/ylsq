const { chromium } = require('playwright')
const path = require('path')

;(async () => {
  const b = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'],
  })
  const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  const errs = [], warns = []
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text())
    if (m.type() === 'warning') warns.push(m.text())
  })
  p.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()) })

  await p.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await p.waitForTimeout(1000)
  if (await p.locator('input[name="password"]').count()) {
    await p.locator('input[name="password"]').fill('12345')
    await p.locator('button.login-submit').click()
    await p.waitForTimeout(1500)
  }
  await p.waitForTimeout(2500)

  // 进入楼栋
  const chips = p.locator('.filter-chip')
  await chips.nth(0).click().catch(() => {})
  await p.waitForTimeout(500)
  const tree = p.locator('.tree-building')
  console.log('TREE_BUILDINGS', await tree.count())
  if (await tree.count()) {
    await tree.first().click().catch(() => {})
    await p.waitForTimeout(1400)
  }
  const floorSel = '.tree-floor, .floor-row, .floor-item, .tree-node-floor'
  const nf = await p.locator(floorSel).count()
  console.log('FLOOR_NODES', nf)
  console.log('CAPTION', await p.evaluate(() => document.querySelector('.stage-caption, .caption')?.textContent?.trim() || ''))
  if (nf) {
    await p.locator(floorSel).first().click().catch(() => {})
    await p.waitForTimeout(1800)
  }
  console.log('CAPTION2', await p.evaluate(() => document.querySelector('.stage-caption, .caption')?.textContent?.trim() || ''))

  const shot = path.join(__dirname, 'floor-after.png')
  await p.screenshot({ path: shot })

  // 图层切换后仍要正常（原来的效果）
  const btns = p.locator('.stage-toolbar button')
  // 热力图层：房间地板应按 getRoomColor 变色，验证增强贴图没有破坏图层着色
  await btns.nth(2).click().catch(() => {})
  await p.waitForTimeout(900)
  const shotHeat = path.join(__dirname, 'floor-heat.png')
  await p.screenshot({ path: shotHeat })
  for (let i = 0; i < Math.min(await btns.count(), 8); i++) {
    await btns.nth(i).click().catch(() => {})
    await p.waitForTimeout(180)
  }
  const shot2 = path.join(__dirname, 'floor-layer.png')
  await p.screenshot({ path: shot2 })

  const fps = await p.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now()
    const f = () => { n++; const el = performance.now() - t0; if (el < 2000) requestAnimationFrame(f); else res(+(n / (el / 1000)).toFixed(1)) }
    requestAnimationFrame(f)
  }))
  console.log('FPS', fps)
  console.log('ERRORS', JSON.stringify(errs.slice(0, 15)))
  console.log('WARNS', JSON.stringify(warns.filter(w => w.includes('realism')).slice(0, 10)))
  console.log('SHOTS', shot, shotHeat, shot2)
  await b.close()
})()
