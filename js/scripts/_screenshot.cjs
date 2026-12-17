const { chromium } = require('playwright')
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', e => console.log('ERR:', e.message))
  
  await page.goto('http://localhost:5174/', { waitUntil: 'networkidle' })
  await page.waitForTimeout(3000)

  // 注入紧急告警弹窗
  await page.evaluate(async () => {
    const mod = await import('/src/composables/useTwin.js')
    const twin = mod.useTwin()
    twin.state.emergencyAlert = {
      id: 'AL-9999', type: '跌倒告警', level: '紧急',
      roomId: 'A-104', roomNumber: 'A-104',
      source: '人员#104 在监控区域发生跌倒，已自动分派社区工单',
      time: new Date().toLocaleTimeString('zh-CN', { hour12: false })
    }
  })
  await page.waitForTimeout(1500)

  const popup = page.locator('.emergency-popup')
  if (await popup.count()) {
    await popup.screenshot({ path: 'D:/ylsq/emergency-popup.png' })
    console.log('✅ 弹窗截图已保存: D:/ylsq/emergency-popup.png')
  } else {
    await page.screenshot({ path: 'D:/ylsq/emergency-popup.png', fullPage: true })
    console.log('⚠️ 未检测到弹窗，保存全屏截图')
  }
  await browser.close()
})()