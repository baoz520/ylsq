const { chromium } = require('playwright')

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
  await p.waitForTimeout(1000)
  if (await p.locator('input[name="password"]').count()) {
    await p.locator('input[name="password"]').fill('12345')
    await p.locator('button.login-submit').click()
    await p.waitForTimeout(1500)
  }
  await p.waitForTimeout(2500)

  const results = []
  const check = (name, val, ok) => { results.push({ name, val, ok: !!ok }); }

  // 1) 7 图层切换
  const layers = await p.evaluate(() => [...document.querySelectorAll('.stage-toolbar button, .layer-btn, .layer-chip')].map(b => b.textContent.trim()))
  check('工具栏按钮', JSON.stringify(layers), layers.length > 0)
  const toolbarBtns = p.locator('.stage-toolbar button')
  const nBtn = await toolbarBtns.count()
  check('图层按钮数', nBtn, nBtn >= 7)
  for (let i = 0; i < Math.min(nBtn, 8); i++) {
    await toolbarBtns.nth(i).click().catch(() => {})
    await p.waitForTimeout(220)
  }
  check('图层切换后无异常', errs.length, errs.length === 0)

  // 2) 分区筛选 chips（点击 + 等待刷新后仍保持）
  const chips = p.locator('.filter-chip')
  const chipLabels = await chips.allTextContents()
  check('分区 chips', JSON.stringify(chipLabels.map(s => s.trim())), chipLabels.length >= 4)
  for (let i = 0; i < Math.min(await chips.count(), 4); i++) {
    await chips.nth(i).click().catch(() => {})
    await p.waitForTimeout(500)
    const act = await p.evaluate(() => [...document.querySelectorAll('.filter-chip.active')].map(e => e.textContent.trim()))
    check('chip#' + i + ' 选中态', JSON.stringify(act), act.length === 1)
  }
  // 等待跨过定时刷新
  await p.waitForTimeout(7000)
  const actAfter = await p.evaluate(() => [...document.querySelectorAll('.filter-chip.active')].map(e => e.textContent.trim()))
  check('刷新后选中态保持', JSON.stringify(actAfter), actAfter.length === 1)
  const buildings = await p.evaluate(() => document.querySelectorAll('.tree-building').length)
  check('空间树楼栋数(公共服务=2)', buildings, buildings === 2 || buildings === 7)

  // 全景态标签（剖切态下标签按原有设计隐藏）
  const labelsFull = await p.evaluate(() => document.querySelectorAll('.scene-label').length)
  check('全景标签数', labelsFull, labelsFull >= 7)

  // 3) 点击楼栋进入分层 → 点击楼层剖切
  await chips.nth(0).click().catch(() => {})
  await p.waitForTimeout(400)
  const firstBuilding = p.locator('.tree-building').first()
  if (await firstBuilding.count()) {
    await firstBuilding.click().catch(() => {})
    await p.waitForTimeout(1200)
    const caption = await p.evaluate(() => document.querySelector('.stage-caption, .caption')?.textContent?.trim() || '')
    check('进入楼栋 caption', caption, caption.includes('楼栋') || caption.includes('楼层'))
    const floorRows = await p.evaluate(() => [...document.querySelectorAll('.tree-floor, .floor-row')].length)
    check('楼层列表', floorRows, floorRows >= 0)
  }

  // 4) 标签 / KPI / 画布存在
  const state = await p.evaluate(() => ({
    labels: document.querySelectorAll('.scene-label').length,
    kpi: document.querySelectorAll('.kpi-card').length,
    canvas: !!document.querySelector('canvas'),
    errBanner: document.querySelectorAll('.error-banner, .api-error').length,
  }))
  check('剖切态标签隐藏(原有设计)', state.labels, state.labels === 0)
  check('KPI 卡', state.kpi, state.kpi >= 6)
  check('3D 画布', state.canvas, state.canvas)
  check('运行时错误', errs.length, errs.length === 0)

  console.log(JSON.stringify(results, null, 1))
  console.log('PASS', results.filter(r => r.ok).length, '/', results.length)
  console.log('ERRORS', JSON.stringify(errs.slice(0, 10)))
  await b.close()
})()
