const { chromium } = require('playwright')

;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox'],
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
    await page.waitForTimeout(3500)
  }

  const read = async () => page.evaluate(() => {
    const cards = [...document.querySelectorAll('.kpi-card')].map((c) => ({
      label: c.querySelector('.kpi-label')?.textContent?.trim(),
      value: c.querySelector('.kpi-value')?.textContent?.trim(),
    }))
    const status = document.querySelector('.status-real, .status-sim')?.textContent?.trim()
    return { cards, status }
  })

  const t1 = await read()
  console.log('T1', JSON.stringify(t1))
  await page.waitForTimeout(6000)
  const t2 = await read()
  console.log('T2', JSON.stringify(t2))
  console.log('CHANGED', JSON.stringify({
    t1: t1.cards.map(c => c.value),
    t2: t2.cards.map(c => c.value),
  }))
  console.log('ERRORS', JSON.stringify(errors.slice(0, 10)))
  await browser.close()
})()
