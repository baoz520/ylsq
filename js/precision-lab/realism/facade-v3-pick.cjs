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
  await p.waitForTimeout(800)
  if (await p.locator('input[name="password"]').count()) {
    await p.locator('input[name="password"]').fill('12345')
    await p.locator('button.login-submit').first().click()
    await p.waitForTimeout(3500)
  }
  await p.locator('.tree-building').first().click()
  await p.waitForTimeout(1100)
  await p.locator('.tree-floor, .floor-row').first().click()
  await p.waitForTimeout(1100)

  const roomEls = await p.evaluate(() =>
    [...document.querySelectorAll('button,div,li')]
      .filter((e) => /^A-101$/.test((e.textContent || '').trim()))
      .slice(0, 6)
      .map((e) => ({ tag: e.tagName, cls: e.className, text: e.textContent.trim().slice(0, 40) })))

  const captionBefore = await p.evaluate(() =>
    (document.querySelector('.stage-caption, .caption')?.textContent || '').trim())
  const room = p.locator('button.room-info').filter({ hasText: 'A-101' }).first()
  let roomClick = 'not-found'
  if (await room.count()) {
    await room.click({ force: true }).catch((e) => { roomClick = 'error: ' + e.message })
    if (roomClick === 'not-found') {
      await p.waitForTimeout(900)
      roomClick = await p.evaluate(() =>
        (document.querySelector('.stage-caption, .caption')?.textContent || '').trim())
    }
  }
  console.log(JSON.stringify({ roomEls, captionBefore, roomClick, errors: errs.slice(0, 10) }, null, 2))
  await b.close()
})()
