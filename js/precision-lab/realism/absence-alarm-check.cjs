const { chromium } = require('D:/ylsq/js/node_modules/playwright')
const net = require('net')

async function sendTcp(obj) {
  return new Promise((resolve) => {
    const c = net.connect(8888, '127.0.0.1', () => {
      c.write(JSON.stringify(obj) + '\n')
      setTimeout(() => { c.end(); resolve() }, 200)
    })
    c.on('error', () => resolve())
  })
}

;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errs = []
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })

  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(600)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').click()
    await page.waitForTimeout(5500)
  }

  await sendTcp({
    data: {
      kind: 'alert',
      detail: '超时警报：门磁（er）数值自 2026-12-22 14:33:00 起由 0 变为 1 并保持至今，已满 2 秒没有变化，请及时关注现场情况。',
      label: '社区工作人员',
      screen: 's-home',
      ts: Date.now(),
    },
  })

  await page.waitForSelector('.emergency-backdrop', { timeout: 12000 })
  const info = await page.evaluate(() => {
    const el = document.querySelector('.emergency-backdrop')
    return {
      title: el.querySelector('.emergency-title')?.textContent,
      source: el.querySelector('.emergency-source')?.textContent,
      room: el.querySelector('.meta-item')?.textContent,
    }
  })
  console.log('EMERGENCY', JSON.stringify(info, null, 2))
  console.log('ERRORS', errs.length, errs.slice(0, 3))
  await page.screenshot({ path: 'D:/ylsq/js/precision-lab/realism/absence-alarm-check.png' })
  await browser.close()
  process.exit(0)
})()
