// V3.3 人物密度验收：实拍 12 个生活节点 + 行走位移 + 贴地 + 帧率(人物显示/隐藏) + 控制台错误
const { chromium } = require('playwright')
const path = require('path')
const fs = require('fs')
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

  const report = { shots: [], errors, views: [] }
  const take = async (name) => { await shot(page, name); report.shots.push(name) }
  // 指定相机位置与观察目标（不依赖默认俯视方向），并关闭调试辅助线保持画面干净
  const lookFrom = async (name, tx, ty, tz, cx, cy, cz) => {
    await page.evaluate(([a, b, c, d, e, f]) => {
      const insp = window.__YLSQ_DEBUG__?.inspector
      if (!insp) return
      insp.disable?.()
      insp.camera.position.set(d, e, f)
      insp.controls.target.set(a, b, c)
      insp.controls.update()
    }, [tx, ty, tz, cx, cy, cz])
    await page.waitForTimeout(900)
    report.views.push({ name, target: [tx, ty, tz], camera: [cx, cy, cz] })
    await take(name)
  }

  const s0 = await snap(page)
  report.meshes = s0.meshes
  report.peopleTotal = s0.people.length
  report.walkers = s0.people.filter(p => p.walking).length
  report.seated = s0.people.filter(p => !p.walking && p.seatAnchorId).length
  report.standing = s0.people.filter(p => !p.walking && !p.seatAnchorId).length
  const off = (s) => s.people.filter(p => p.offGround == null || p.offGround > (p.seatAnchorId ? 0.6 : 0.15) || p.offGround < -0.2)
    .map(p => ({ x: p.x, y: p.y, z: p.z, offGround: p.offGround, walking: p.walking }))
  report.offGround = off(s0)
  report.conflicts = s0.conflicts.length

  // 01 园区全景（默认视角，先关闭调试辅助线）
  await page.evaluate(() => window.__YLSQ_DEBUG__?.inspector?.disable?.())
  await page.waitForTimeout(400)
  await take('v33-01-campus-overview.png')

  // 02 中央疗愈花园：环道、长椅、水池、亭子
  await lookFrom('v33-02-garden-ring.png', 0, 1.2, 32, 15, 11, 57)
  await lookFrom('v33-03-bench-seated.png', 14.6, 0.9, 32, 20.5, 2.3, 36.0)
  await lookFrom('v33-04-pergola-rest.png', -24, 1.0, 32, -15.5, 2.6, 35.8)
  await lookFrom('v33-05-pond-viewers.png', 2.2, 1.0, 40.2, -4.0, 2.4, 46.5)
  // 03 中轴连廊（北段交叉口 / 南段）
  await lookFrom('v33-06-corridor-north.png', 0, 1.3, -25, 6.8, 2.5, -20.5)
  await lookFrom('v33-07-corridor-south.png', -0.4, 1.2, 64, 6.8, 2.3, 67.5)
  await lookFrom('v33-08-axis-gate.png', 1.5, 1.2, 81, 8.5, 3.4, 87.5)
  // 04 生活节点
  await lookFrom('v33-09-activity-center.png', 42, 1.1, 36, 48, 2.8, 41.5)
  await lookFrom('v33-10-gateball-spectators.png', 24.2, 1.0, 55.2, 16.5, 3.0, 50.0)
  await lookFrom('v33-11-horticulture.png', -52.8, 1.0, 27.4, -45.5, 2.8, 33.5)
  await lookFrom('v33-12-link-west.png', 0, 1.2, -29, 8.0, 3.2, -23.5)

  // 05 行走位移：每秒推进一次共 12 秒，记录每位行走人物相对起点的最大位移
  const base = (await snap(page)).people.filter(p => p.walking).map(p => ({ x: p.x, z: p.z }))
  const maxD = base.map(() => 0)
  let s1 = null
  for (let k = 0; k < 12; k++) {
    s1 = await page.evaluate(() => window.__YLSQ_DEBUG__?.advance?.(1))
    s1.people.filter(p => p.walking).forEach((p, i) => {
      maxD[i] = Math.max(maxD[i], Math.hypot(p.x - base[i].x, p.z - base[i].z))
    })
  }
  report.walkerMaxMove12s = maxD.map(d => +d.toFixed(2))
  report.stuckWalkers = maxD.map((d, i) => ({ i, d: +d.toFixed(2) })).filter(w => w.d < 2.5)
  report.afterAdvanceOffGround = off(s1).length

  // 06 帧率：人物显示 / 隐藏 各采样 2 秒（回到全景视角）
  const measure = () => page.evaluate(() => new Promise((resolve) => {
    let frames = 0
    const t0 = performance.now()
    const tick = () => {
      frames++
      if (performance.now() - t0 < 2000) requestAnimationFrame(tick)
      else resolve(+(frames / ((performance.now() - t0) / 1000)).toFixed(1))
    }
    requestAnimationFrame(tick)
  }))
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForTimeout(4000)
  report.fpsPeopleVisible = await measure()
  await page.evaluate(() => window.__YLSQ_DEBUG__?.inspector?.world?.peopleSystem?.setVisible(false))
  await page.waitForTimeout(500)
  report.fpsPeopleHidden = await measure()
  await page.evaluate(() => window.__YLSQ_DEBUG__?.inspector?.world?.peopleSystem?.setVisible(true))

  report.errors = errors
  fs.writeFileSync(path.join(OUT, 'v33-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
  await browser.close()
})()
