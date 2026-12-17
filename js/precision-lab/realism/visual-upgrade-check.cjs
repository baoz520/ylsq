const { chromium } = require('playwright')
const path = require('path')

;(async () => {
  const b = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox'],
  })
  const report = {}

  // ── 数字孪生：多分辨率 + 主题色 + 控制台 ──
  {
    const p = await b.newPage({ viewport: { width: 1600, height: 900 } })
    const errs = []
    p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
    await p.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
    await p.waitForTimeout(800)
    if (await p.locator('input[name="password"]').count() && await p.locator('input[name="password"]').first().isVisible()) {
      await p.locator('input[name="password"]').fill('12345')
      await p.locator('button.login-submit').first().click()
      await p.waitForTimeout(3000)
    }
    const theme = await p.evaluate(() => {
      const top = getComputedStyle(document.querySelector('.topbar'))
      const kpi = getComputedStyle(document.querySelector('.kpi-card'))
      return { topbarBg: top.backgroundColor, kpiBorder: kpi.borderTopColor,
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() }
    })
    const sizes = {}
    for (const w of [1600, 1240, 1080, 768, 390]) {
      await p.setViewportSize({ width: w, height: 820 })
      await p.waitForTimeout(300)
      sizes[w] = await p.evaluate(() => ({
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        stageH: Math.round(document.querySelector('.stage-wrap')?.getBoundingClientRect().height || 0),
      }))
    }
    await p.setViewportSize({ width: 1600, height: 900 })
    await p.waitForTimeout(400)
    await p.screenshot({ path: path.join(__dirname, 'upgrade-twin.png') })
    report.twin = { theme, sizes, errors: errs.slice(0, 8) }
    await p.close()
  }

  // ── 运营后台：主题色 + 控制台 ──
  {
    const p = await b.newPage({ viewport: { width: 1600, height: 900 } })
    const errs = []
    p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
    p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
    await p.goto('http://127.0.0.1:5175/', { waitUntil: 'networkidle' })
    await p.waitForTimeout(1200)
    const pw = p.locator('input[name="password"]')
    if (await pw.count() && await pw.first().isVisible()) {
      await pw.first().fill('12345')
      const btn = p.locator('button[type="submit"]:visible').first()
      if (await btn.count()) await btn.click()
      await p.waitForTimeout(2000)
    }
    const theme = await p.evaluate(() => {
      const rail = getComputedStyle(document.querySelector('.rail'))
      const indigo = getComputedStyle(document.documentElement).getPropertyValue('--color-indigo').trim()
      const chartSvg = document.querySelector('svg')
      return { railBg: rail.backgroundImage.slice(0, 60), indigo,
        scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth,
        hasChart: !!chartSvg }
    })
    await p.screenshot({ path: path.join(__dirname, 'upgrade-admin.png') })
    report.admin = { theme, errors: errs.slice(0, 8) }
    await p.close()
  }

  console.log(JSON.stringify(report, null, 2))
  await b.close()
})()
