// 验证：数字孪生右上角设置图标 → 设置弹窗 → 保存/测试发送 → 点击场景数据经后端转发到另一设备
const { chromium } = require('playwright')
const net = require('net')
const fs = require('fs')
const path = require('path')

const PORT = 19011
const received = []

const server = net.createServer((sock) => {
  let buf = ''
  sock.on('data', (d) => {
    buf += d.toString('utf8')
    let idx
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim()
      buf = buf.slice(idx + 1)
      if (!line) continue
      try { received.push(JSON.parse(line)) } catch (_) { received.push({ _raw: line }) }
    }
  })
})

const outDir = path.join(__dirname, 'realism')

;(async () => {
  await new Promise((res) => server.listen(PORT, '127.0.0.1', res))
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()) })

  const results = []
  const check = (name, cond, detail = '') => {
    results.push({ name, pass: !!cond, detail })
    console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? `  [${detail}]` : ''))
  }

  await page.goto('http://127.0.0.1:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="username"]').fill('twin')
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').click()
  }
  await page.waitForSelector('.settings-btn', { timeout: 15000 })
  await page.waitForTimeout(2500)

  // 记录测试前的原始发送配置，结束时恢复
  const origCfg = await page.evaluate(async () => {
    const tk = localStorage.getItem('xfyy-twin-token')
    const r = await fetch('http://127.0.0.1:5000/api/outbound/config', { headers: { Authorization: 'Bearer ' + tk } })
    const d = await r.json()
    return d.config || null
  })

  // 1. 右上角设置图标可见
  const gear = page.locator('.settings-btn')
  check('右上角存在设置图标', await gear.isVisible())
  const gearBox = await gear.boundingBox()
  check('设置图标位于右上角区域', gearBox && gearBox.x > 1200 && gearBox.y < 80, JSON.stringify(gearBox))
  await page.screenshot({ path: path.join(outDir, 'outbound-ui-topbar.png') })

  // 2. 打开设置弹窗
  await gear.click()
  await page.waitForSelector('.bs-modal', { timeout: 5000 })
  await page.waitForTimeout(600)
  check('点击图标打开后端发送设置弹窗', await page.locator('.bs-modal').isVisible())
  const title = await page.locator('.bs-title h3').innerText()
  check('弹窗标题正确', title.includes('后端发送设置'), title)
  check('存在“接收到的告警一并转发”开关且默认开启',
    (await page.locator('.bs-alarm-row').count()) === 1 && await page.locator('.bs-alarm-row .bs-switch').isChecked())
  await page.screenshot({ path: path.join(outDir, 'outbound-ui-modal.png') })

  // 3. 填配置：启用 + TCP + 127.0.0.1:19011
  const sw = page.locator('.bs-switch-row .bs-switch')
  if (!(await sw.isChecked())) await sw.check()
  await page.locator('.bs-field-host input').fill('127.0.0.1')
  const numInputs = page.locator('.bs-grid input[type="number"]')
  await numInputs.nth(0).fill(String(PORT))
  await page.locator('.bs-btn.primary').click()
  await page.waitForTimeout(800)
  const notice = await page.locator('.bs-notice').last().innerText().catch(() => '')
  check('保存设置成功提示', notice.includes('已保存') && notice.includes('已开启'), notice)

  // 4. 测试发送
  await page.locator('.bs-btn.ghost').click()
  await page.waitForTimeout(900)
  const notice2 = await page.locator('.bs-notice').last().innerText().catch(() => '')
  check('测试发送成功提示', notice2.includes('测试消息已发送'), notice2)
  check('接收设备收到 test 消息', received.some((m) => m.type === 'test'), JSON.stringify(received.slice(-2)))
  const logsCount = await page.locator('.bs-log').count()
  check('弹窗内显示发送记录', logsCount >= 1, `logs=${logsCount}`)
  await page.screenshot({ path: path.join(outDir, 'outbound-ui-modal-saved.png') })

  // 5. 关闭弹窗，点击空间树：楼栋 → 楼层 → 房间
  await page.locator('.bs-close').click()
  await page.waitForTimeout(300)
  check('弹窗已关闭', (await page.locator('.bs-modal').count()) === 0)
  check('设置图标显示已开启指示点', (await page.locator('.settings-on-dot').count()) === 1)

  // A 座默认展开，点击 B 座（第 2 个）展开并选中
  await page.locator('.tree-row').nth(1).click()
  await page.waitForTimeout(500)
  await page.locator('.floor-row').first().click()
  await page.waitForTimeout(500)
  await page.locator('.room-chip').first().click()
  await page.waitForTimeout(1200)

  const clicks = received.filter((m) => m.type === 'click')
  const actions = clicks.map((m) => m.action)
  check('点击楼栋/楼层/房间已转发到接收设备', actions.includes('building') && actions.includes('floor') && actions.includes('room'), actions.join(','))
  const roomMsg = clicks.find((m) => m.action === 'room')
  check('房间点击消息带房间快照', roomMsg && roomMsg.room && roomMsg.room.id && roomMsg.room.temp !== undefined, JSON.stringify(roomMsg && { roomId: roomMsg.roomId, room: roomMsg.room && roomMsg.room.id }))

  // 6. 点击告警流转按钮（右侧面板）
  const advBtn = page.locator('.alert-row .mini-btn').first()
  if (await advBtn.count()) {
    const before = received.filter((m) => m.type === 'click').length
    await advBtn.click()
    await page.waitForTimeout(1000)
    const after = received.filter((m) => m.type === 'click').length
    check('告警流转点击已转发', after > before, `${before}->${after}`)
  }

  // 7. 再次打开设置应回显已保存配置
  await gear.click()
  await page.waitForSelector('.bs-modal')
  await page.waitForTimeout(700)
  const hostVal = await page.locator('.bs-field-host input').inputValue()
  const portVal = await page.locator('.bs-grid input[type="number"]').nth(0).inputValue()
  check('重新打开设置回显已保存配置', hostVal === '127.0.0.1' && portVal === String(PORT), `${hostVal}:${portVal}`)
  const modalBox = await page.locator('.bs-modal').boundingBox()
  check('弹窗未超出视口', modalBox && modalBox.x >= 0 && modalBox.y >= 0 && modalBox.x + modalBox.width <= 1600 && modalBox.y + modalBox.height <= 900, JSON.stringify(modalBox))

  check('浏览器控制台无错误', errors.length === 0, errors.slice(0, 3).join(' | '))

  // 清理：恢复测试前的后端发送配置（不覆盖用户原有设置）
  const token = await page.evaluate(() => localStorage.getItem('xfyy-twin-token'))
  const restoreCfg = origCfg || { enabled: false, mode: 'connect', host: '', port: 9000, protocol: 'tcp', targetPeer: '', actions: ['building', 'room', 'alert', 'call', 'other'], forwardAlarms: true }
  await page.evaluate(async ({ tk, cfg }) => {
    await fetch('http://127.0.0.1:5000/api/outbound/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk },
      body: JSON.stringify(cfg),
    })
  }, { tk: token, cfg: restoreCfg })

  await browser.close()
  server.close()
  const failed = results.filter((r) => !r.pass)
  console.log('\nRESULT:', failed.length ? `FAIL (${failed.length})` : 'PASS')
  fs.writeFileSync(path.join(outDir, 'outbound-ui-report.json'), JSON.stringify({ results, receivedCount: received.length }, null, 2))
  process.exit(failed.length ? 1 : 0)
})().catch((e) => {
  console.error('SCRIPT ERROR', e)
  server.close()
  process.exit(2)
})
