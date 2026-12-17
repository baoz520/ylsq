const { chromium } = require('playwright')
const path = require('path')

;(async () => {
  const b = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  })
  const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
  const errs = []
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })

  await p.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await p.waitForTimeout(1000)
  if (await p.locator('input[name="password"]').count()) {
    await p.locator('input[name="password"]').fill('12345')
    await p.locator('button.login-submit').click()
    await p.waitForTimeout(2000)
  }
  // 等前端完成首轮告警登记（seenAlertIds 初始化）
  await p.waitForTimeout(3000)

  // 注入一条新的紧急告警（页面内带 Bearer 令牌直连后端 5000）
  const tag = Date.now()
  const resp = await p.evaluate(async (tag) => {
    const token = localStorage.getItem('xfyy-twin-token') || ''
    const r = await fetch('http://127.0.0.1:5000/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ roomId: 'A-101', type: '跌倒告警', level: '紧急', source: '卫生间毫米波雷达 · 演练' + tag }),
    })
    return r.status + ' ' + (await r.text()).slice(0, 80)
  }, tag)
  console.log('POST alert status', resp)

  // 等轮询/WS 带回新告警并弹窗
  await p.waitForSelector('.emergency-popup', { timeout: 15000 }).catch(() => {})
  await p.waitForTimeout(700)

  const info = await p.evaluate(() => {
    const pop = document.querySelector('.emergency-popup')
    const bd = document.querySelector('.emergency-backdrop')
    const beacon = document.querySelector('.emergency-beacon')
    const siren = document.querySelector('.emergency-siren')
    const mute = document.querySelector('.emergency-btn.ghost')
    const locate = document.querySelector('.emergency-btn.primary')
    const cs = pop ? getComputedStyle(pop) : null
    const bs = bd ? getComputedStyle(bd) : null
    return {
      hasPopup: !!pop, hasBackdrop: !!bd,
      beacon: beacon?.textContent?.trim(),
      title: document.querySelector('.emergency-title')?.textContent?.trim(),
      badge: document.querySelector('.emergency-badge')?.textContent?.trim(),
      metaCount: document.querySelectorAll('.meta-item').length,
      sirenRings: document.querySelectorAll('.siren-ring').length,
      muteText: mute?.textContent?.trim(), locateText: locate?.textContent?.trim(),
      popupAnim: cs?.animationName, backdropAnim: bs?.animationName,
      popupShadow: cs?.boxShadow?.slice(0, 90),
    }
  })
  console.log('INFO', JSON.stringify(info, null, 1))

  const shot = path.join(__dirname, 'emergency-popup-after.png')
  await p.screenshot({ path: shot })

  // 验证静音按钮
  await p.locator('.emergency-btn.ghost').click()
  await p.waitForTimeout(200)
  console.log('MUTE AFTER CLICK', await p.locator('.emergency-btn.ghost').textContent())
  // 验证定位按钮关闭弹窗
  await p.locator('.emergency-btn.primary').click()
  await p.waitForTimeout(400)
  console.log('POPUP AFTER LOCATE', await p.locator('.emergency-popup').count())

  console.log('ERRORS', JSON.stringify(errs.slice(0, 10)))
  console.log('SHOT', shot)
  await b.close()
})()
