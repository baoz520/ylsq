const { chromium } = require('playwright')
const path = require('path')
const os = require('os')

;(async () => {
  const b = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'],
  })
  const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  const errs = [], warns = []
  p.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text())
    if (m.type() === 'warning') warns.push(m.text())
  })
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  p.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()) })

  await p.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await p.waitForTimeout(1200)
  // 通过登录门禁（账号 twin / 初始密码 12345，后端按 system=twin 校验）
  if (await p.locator('input[name="password"]').count()) {
    await p.locator('input[name="password"]').fill('12345')
    await p.locator('button.login-submit').click()
    await p.waitForTimeout(1200)
  }
  await p.waitForTimeout(3500)

  // 帧率采样
  const fps = await p.evaluate(() => new Promise((res) => {
    let n = 0; const t0 = performance.now()
    const f = () => { n++; const el = performance.now() - t0; if (el < 2200) requestAnimationFrame(f); else res(+(n / (el / 1000)).toFixed(1)) }
    requestAnimationFrame(f)
  }))
  const info = await p.evaluate(() => ({
    title: document.title,
    styleSheets: document.styleSheets.length,
    cssRules: [...document.styleSheets].map(s => { try { return s.cssRules.length } catch (e) { return 'ERR' } }),
    bodyFont: getComputedStyle(document.body).fontFamily,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    canvas: (() => { const c = document.querySelector('canvas'); return c ? { w: c.width, h: c.height } : null })(),
    labels: document.querySelectorAll('.scene-label').length,
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
  }))
  const out = path.join(os.tmpdir(), 'ylsq-realism-after.png')
  await p.screenshot({ path: out, fullPage: false })
  console.log('FPS', fps)
  console.log('INFO', JSON.stringify(info))
  console.log('ERRORS', JSON.stringify(errs.slice(0, 12)))
  console.log('WARNS', JSON.stringify(warns.filter(w => w.includes('realism')).slice(0, 8)))
  console.log('SHOT', out)
  await b.close()
})()
