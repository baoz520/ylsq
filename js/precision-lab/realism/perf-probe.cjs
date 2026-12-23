// 性能探针：分场景测帧率，定位卡顿来源（不改模型/贴图/功能）
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')

const OUT = __dirname

;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.setDefaultTimeout(120000)
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto('http://127.0.0.1:5174/?debug=1', { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').first().click()
    await page.waitForTimeout(3000)
  }
  await page.waitForTimeout(2500)
  await page.evaluate(() => window.__YLSQ_DEBUG__?.inspector?.disable?.())

  const measure = (ms = 3000) => page.evaluate((dur) => new Promise((resolve) => {
    let frames = 0
    const t0 = performance.now()
    const tick = () => {
      frames++
      if (performance.now() - t0 < dur) requestAnimationFrame(tick)
      else resolve(+(frames / ((performance.now() - t0) / 1000)).toFixed(1))
    }
    requestAnimationFrame(tick)
  }), ms)

  const report = {}
  report.fpsBaseline = await measure()
  await page.evaluate(() => { const w = window.__YLSQ_DEBUG__?.inspector?.world; w?.peopleSystem?.setVisible(false); w?.peopleSystem?.group?.parent && null })
  await page.evaluate(() => { const w = window.__YLSQ_DEBUG__?.inspector?.world; if (w?.peopleSystem) w.peopleSystem.group.visible = false })
  await page.waitForTimeout(400)
  report.fpsNoPeople = await measure()
  await page.evaluate(() => { const w = window.__YLSQ_DEBUG__?.inspector?.world; w?.traffic?.setEnabled(false) })
  await page.waitForTimeout(400)
  report.fpsNoPeopleNoTraffic = await measure()
  await page.evaluate(() => { const w = window.__YLSQ_DEBUG__?.inspector?.world; if (w?.peopleSystem) w.peopleSystem.group.visible = true; w?.traffic?.setEnabled(true) })
  await page.waitForTimeout(400)

  // 进入某栋楼层再退出（触发楼层剖切渐隐/渐显后，观察是否变卡）
  await page.evaluate(() => {
    const app = document.querySelector('#app')?.__vue_app__?.config?.globalProperties?.$store
    return !!app
  })
  // 通过 UI 点击楼栋标签进入楼层视图
  const label = page.locator('.scene-label').first()
  if (await label.count()) {
    await label.click({ force: true })
    await page.waitForTimeout(2500)
    report.fpsBuildingView = await measure()
    // 尝试点楼层按钮进入楼层视图
    const floorBtn = page.locator('.floor-btn, .floor-chip, [data-floor]').first()
    if (await floorBtn.count()) {
      await floorBtn.click({ force: true }).catch(() => {})
      await page.waitForTimeout(2500)
      report.fpsFloorView = await measure()
    }
    await page.locator('.reset-btn').first().click({ force: true }).catch(() => {})
    await page.waitForTimeout(2500)
    report.fpsAfterExit = await measure()
  }

  // 主线程长任务统计
  report.longTasks = await page.evaluate(() => new Promise((resolve) => {
    let count = 0, total = 0, max = 0
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) { count++; total += e.duration; max = Math.max(max, e.duration) }
    })
    try { obs.observe({ entryTypes: ['longtask'] }) } catch (e) {}
    setTimeout(() => { obs.disconnect(); resolve({ count, total: Math.round(total), max: Math.round(max) }) }, 3000)
  }))

  report.errors = errors
  fs.writeFileSync(path.join(OUT, 'perf-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
})()
