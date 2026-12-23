// 验证后端 TCP 门磁开/关与接收消息经 WebSocket 推送并在 5174 弹出消息弹窗
const { chromium } = require('../../node_modules/playwright')
const net = require('net')

;(async () => {
  const b = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox'],
  })
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } })
  const errs = []
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message))
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })

  await p.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await p.waitForTimeout(800)
  if (await p.locator('input[name="password"]').count()) {
    await p.locator('input[name="password"]').fill('12345')
    await p.locator('button.login-submit').click()
    await p.waitForTimeout(2500)
  }

  const send = (obj) => new Promise((res) => {
    const c = net.connect(8888, '127.0.0.1', () => {
      c.write(JSON.stringify(obj) + '\n')
      setTimeout(() => { c.end(); res() }, 250)
    })
    c.on('error', () => res())
  })
  const readPopup = () => p.evaluate(() => {
    const el = document.querySelector('.tcp-popup')
    return el ? {
      cls: el.className,
      title: el.querySelector('.tcp-popup-title')?.textContent,
      body: el.querySelector('.tcp-popup-body')?.textContent,
      time: el.querySelector('.tcp-popup-time')?.textContent,
    } : null
  })

  // 1) 门开
  await send({ data: { detail: '24小时超时告警通道测试：监控点位 门磁 门开' } })
  await p.waitForSelector('.door-open', { timeout: 10000 }).catch(() => {})
  console.log('DOOR_OPEN', JSON.stringify(await readPopup(), null, 2))
  await p.screenshot({ path: 'D:/ylsq/js/precision-lab/realism/door-open-check.png' })

  // 2) 门关
  await send({ data: { detail: '24小时超时告警通道测试：监控点位 门磁 门关' } })
  await p.waitForSelector('.door-close', { timeout: 10000 }).catch(() => {})
  console.log('DOOR_CLOSE', JSON.stringify(await readPopup(), null, 2))
  await p.screenshot({ path: 'D:/ylsq/js/precision-lab/realism/door-close-check.png' })

  // 3) 通用 TCP 接收消息（10 秒内连发两次触发去重）
  const dup = { data: { detail: '24小时超时告警通道测试：监控点位 门磁' } }
  await send(dup)
  await new Promise((r) => setTimeout(r, 500))
  await send(dup)
  await p.waitForFunction(() => document.querySelector('.tcp-popup-body')?.textContent?.includes('跳过重复'), { timeout: 10000 }).catch(() => {})
  console.log('TCP_LOG', JSON.stringify(await readPopup(), null, 2))
  console.log('ERRORS', errs.length, errs.slice(0, 3))
  await b.close()
  process.exit(0)
})()
