const { chromium } = require('playwright')
const path = require('path')

const OUT = __dirname
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) })
const snap = (page) => page.evaluate(() => window.__YLSQ_DEBUG__?.snapshot?.() || null)
const focus = (page, x, y, z, d) => page.evaluate(([a, b, c, e]) => window.__YLSQ_DEBUG__?.focus?.(a, b, c, e), [x, y, z, d])
const advance = (page, seconds) => page.evaluate((s) => window.__YLSQ_DEBUG__?.advance?.(s), seconds)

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

  const report = { baseline: await snap(page), screenshots: [], errors, focuses: [], advances: [] }
  const take = async (name) => { await shot(page, name); report.screenshots.push(name) }
  const look = async (name, x, y, z, d) => {
    await focus(page, x, y, z, d)
    await page.waitForTimeout(700)
    report.focuses.push({ name, x, y, z, d })
    await take(name)
  }

  // 01 园区完整鸟瞰（默认视角，调试辅助线已开启）
  await page.waitForTimeout(600)
  await take('v312-01-campus-overview.png')

  // 02/03 活动中心、服务中心周边道路
  await look('v312-02-activity-center-roads.png', 44, 6, 23, 62)
  await look('v312-03-service-center-roads.png', 60, 6, -12, 62)

  // 04 运动场（门球场）俯视：场地内不得有树木
  await look('v312-04-sports-field-no-trees.png', 30, 3, 66, 58)

  // 05/06 行道树与路面：环路内侧绿化带
  await look('v312-05-roadside-trees.png', 0, 4, -73, 52)
  await look('v312-06-road-no-lateral-leaves.png', -60, 3, -80, 46)

  // 07 机动车道路近景（东侧环路）
  await look('v312-07-vehicle-road-close.png', 98, 3, 0, 42)

  // 08~11 动态车辆：推进原有渲染循环之外的同步时间，按实际车辆位置聚焦
  await advance(page, 25)
  report.advances.push(25)
  const s1 = await snap(page)
  const car = s1.vehicles?.[0]
  if (car) await look('v312-08-car-driving.png', car.x, 2, car.z, 26)

  await advance(page, 45)
  report.advances.push(45)
  const s2 = await snap(page)
  const car2 = s2.vehicles?.[3] || s2.vehicles?.[0]
  if (car2) await look('v312-09-car-turning.png', car2.x, 2, car2.z, 24)

  // 会车：内环与外环相邻车道
  await look('v312-10-cars-meeting.png', 96, 3, 20, 34)

  // 行人避让：行人所在步道与环路交界
  await advance(page, 20)
  report.advances.push(20)
  await look('v312-11-car-pedestrian.png', 0, 3, 84, 40)

  // 12 停车区域
  await look('v312-12-parking-area.png', 76, 4, 74, 52)

  // 13 运动场周围绿化
  await look('v312-13-sports-surrounding-green.png', 46, 4, 46, 60)

  // 14 空间冲突检测结果（调试面板 + 辅助线）
  await focus(page, 0, 2, 32, 130)
  await page.evaluate(() => window.__YLSQ_DEBUG__?.refresh?.())
  await page.waitForTimeout(800)
  await take('v312-14-conflict-detection.png')

  report.final = await snap(page)
  report.debugEnabled = await page.evaluate(() => !!document.querySelector('.ylsq-debug-panel'))
  report.debugPanelText = await page.evaluate(() => document.querySelector('.ylsq-debug-panel')?.textContent || '')
  await browser.close()

  require('fs').writeFileSync(path.join(OUT, 'v312-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify({
    screenshots: report.screenshots.length,
    errors,
    debugEnabled: report.debugEnabled,
    vegetation: report.baseline?.vegetationReport,
    traffic: report.baseline?.trafficReport,
    vehicles: report.final?.vehicles,
    conflicts: report.final?.conflicts?.length,
    trees: report.final?.trees?.length,
    panel: report.debugPanelText.split('\n').slice(0, 10),
  }, null, 2))
})().catch((e) => { console.error('FATAL', e); process.exit(1) })
