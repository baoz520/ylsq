// =====================================================================
// 馨福颐养社区 · 数字孪生运营中心 — 网站功能 E2E 测试
// =====================================================================
// 用法：
//   1. 先启动开发服务器：npm run dev   (确保 http://127.0.0.1:5174 可访问)
//   2. 运行本脚本：npm run test:web
//   或者直接：node scripts/test-website.mjs
//
// 验证范围：页面加载、KPI、3D 场景、空间树、告警 toast、图层切换、
// 楼栋钻取、房间信息详情、房顶信息弹窗、模块占位、JS 错误检查
// =====================================================================

import { chromium } from 'playwright'

const BASE_URL = 'http://127.0.0.1:5174'
const TWIN_USERNAME = process.env.TWIN_USERNAME || 'twin'
const TWIN_PASSWORD = process.env.TWIN_INITIAL_PASSWORD || '12345'

let passed = 0
let failed = 0
let results = []

function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ✅ ${name}`)
    passed++
    results.push({ name, status: 'PASS', detail })
  } else {
    console.log(`  ❌ ${name}${detail ? ' — ' + detail : ''}`)
    failed++
    results.push({ name, status: 'FAIL', detail })
  }
}

async function main() {
  console.log(`🧪 开始网站功能 E2E 测试：${BASE_URL}\n`)

  let browser
  try {
    browser = await chromium.launch({ headless: true })
  } catch (error) {
    // 本机未下载 Playwright Chromium 时回退到系统 Edge
    browser = await chromium.launch({ headless: true, channel: 'msedge' })
  }
  const context = await browser.newContext({
    viewport: { width: 1600, height: 900 },
  })
  const page = await context.newPage()

  // 捕获控制台错误
  const jsErrors = []
  page.on('pageerror', (err) => jsErrors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') jsErrors.push(msg.text())
  })

  // ---------- 1. 打开页面 ----------
  console.log('─'.repeat(60))
  console.log('1. 页面加载')
  try {
    await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30000 })
    await page.waitForTimeout(1500)
  } catch (e) {
    check('页面能正常打开', false, e.message)
    console.log('--- 结果 ---')
    console.log(`通过: ${passed}, 失败: ${failed}`)
    process.exit(1)
  }

  const title = await page.title()
  check('页面标题包含“数字孪生”', /数字孪生|社区/.test(title), `实际标题: ${title}`)

  const url = page.url()
  check('URL 正确', url.startsWith('http://127.0.0.1:5174'), `实际 URL: ${url}`)

  // ---------- 1.1 账号密码登录 ----------
  console.log('\n' + '─'.repeat(60))
  console.log('1.1 账号密码登录')
  check('未登录时显示登录页', await page.locator('.login-screen').isVisible())
  if (await page.locator('.login-screen').isVisible()) {
    await page.fill('.login-field input[name="username"]', TWIN_USERNAME)
    await page.fill('.login-field input[name="password"]', TWIN_PASSWORD)
    await page.click('.login-submit')
    await page.waitForTimeout(2600)
  }
  check('登录后进入数字孪生', await page.locator('.app').isVisible())
  check('登录后顶栏显示账号', await page.locator('.auth-user-name').isVisible())

  // ---------- 2. KPI 卡片 ----------
  console.log('\n─'.repeat(60))
  console.log('2. KPI 卡片')
  const kpis = await page.locator('.kpi-card').allTextContents()
  check('显示“在住老人”卡片', /在住老人/.test(kpis[0] || ''), kpis[0]?.slice(0, 80))
  check('显示“床位使用率”卡片', /床位使用率/.test(kpis[1] || ''), kpis[1]?.slice(0, 80))
  check('显示“待处置告警”卡片', /待处置告警/.test(kpis[2] || ''), kpis[2]?.slice(0, 80))
  check('显示“护理人员在岗”卡片', /护理人员在岗/.test(kpis[3] || ''), kpis[3]?.slice(0, 80))
  check('显示“室内平均温度”卡片', /室内平均温度/.test(kpis[4] || ''), kpis[4]?.slice(0, 80))

  // ---------- 3. 3D 场景 ----------
  console.log('\n─'.repeat(60))
  console.log('3. Three.js 3D 场景')
  const canvasCount = await page.locator('canvas').count()
  check('页面包含 Three.js canvas', canvasCount > 0, `canvas 数量: ${canvasCount}`)
  check('页面无 Vite 错误遮罩', !(await page.locator('.vite-plugin-error-overlay').count() > 0))

  // ---------- 4. 空间树 ----------
  console.log('\n─'.repeat(60))
  console.log('4. 左侧空间树')
  check('空间树标题可见', await page.locator('text=空间树').isVisible())
  check('空间树包含 A 座', await page.locator('text=颐养公寓 A 座').count() > 0)
  check('空间树包含 F 座', await page.locator('text=认知症照护单元').count() > 0)

  // ---------- 5. 告警 toast ----------
  console.log('\n─'.repeat(60))
  console.log('5. 告警 toast 提示')
  const alertPill = page.locator('text=待处置')
  check('顶栏显示“待处置”按钮', await alertPill.count() > 0)
  await alertPill.first().click()
  // 定时刷新每5秒会弹出“后端数据已更新” toast，这里等待点击后的“待处置” toast 出现
  let toastText = ''
  try {
    await page.waitForFunction(() => {
      const t = document.querySelector('.toast')
      return t && /待处置/.test(t.textContent || '')
    }, { timeout: 3000 })
    toastText = await page.evaluate(() => document.querySelector('.toast')?.textContent || '')
  } catch (e) {
    toastText = await page.evaluate(() => {
      const t = document.querySelector('.toast')
      return t ? t.textContent || '' : ''
    })
  }
  check('点击后 toast 弹窗出现', !!toastText, '未检测到 .toast 元素')
  check('toast 包含告警数量', /待处置/.test(toastText || ''), `实际: ${toastText}`)

  // ---------- 6. 图层切换 ----------
  console.log('\n─'.repeat(60))
  console.log('6. 图层切换')
  const layerLabels = ['常态', '告警', '能耗', '人员']
  for (const label of layerLabels) {
    const btn = page.locator(`button:has-text("${label}")`)
    if (await btn.count() > 0) {
      await btn.first().click()
      await page.waitForTimeout(400)
      check(`切换图层到“${label}”未报错`, true)
    } else {
      check(`找到图层按钮“${label}”`, false, '未找到对应按钮')
    }
  }

  // ---------- 7. 空间树楼栋钻取（点 A 座）----------
  console.log('\n─'.repeat(60))
  console.log('7. 空间树楼栋钻取')
  await page.locator('text=颐养公寓 A 座').first().click()
  await page.waitForTimeout(800)

  const detailPanel = page.locator('.detail-panel, [class*="detail"], section:has-text("颐养公寓 A 座")')
  check('点击楼栋后显示详情面板', await detailPanel.count() > 0)

  // ---------- 8. 点击 1F 楼层 ----------
  console.log('\n─'.repeat(60))
  console.log('8. 进入楼层（显示房间网格）')
  const floor1Btn = page.locator('.floor-row:has-text("1F")')
  check('1F 楼层按钮可见', await floor1Btn.count() > 0)
  await floor1Btn.first().click()
  await page.waitForTimeout(600)

  const roomGrid = page.locator('.room-grid')
  check('楼层下显示房间网格', await roomGrid.count() > 0)
  const roomChips = page.locator('.room-chip')
  const roomCount = await roomChips.count()
  check('房间网格中有房间 chip', roomCount > 0, `房间 chip 数量: ${roomCount}`)

  // ---------- 9. 房间信息详情（核心测试）----------
  console.log('\n─'.repeat(60))
  console.log('9. 房间信息详情（点击房间查看详情）')
  const firstRoom = roomChips.first()
  const roomNumberText = await firstRoom.textContent()
  check(`能获取第一个房间号：${roomNumberText}`, !!roomNumberText, roomNumberText)

  await firstRoom.click()
  await page.waitForTimeout(800)

  // 右侧应切换到房间详情视图
  const roomDetailTitle = page.locator('.detail-panel .panel-title h2')
  const roomTitleText = await roomDetailTitle.textContent()
  check(`房间详情标题显示房间号：${roomTitleText}`, /A-1\d\d/.test(roomTitleText || ''), `实际: ${roomTitleText}`)

  // 房间基础信息
  const roomBody = page.locator('.detail-body')
  const bodyText = await roomBody.textContent()
  check('房间详情包含户型/面积/楼层/楼栋', /㎡/.test(bodyText || '') && /F/.test(bodyText || ''), `实际: ${(bodyText || '').slice(0, 120)}`)

  // 老人信息（A-101 有 2 位老人，应该显示 resident-list）
  const residentList = page.locator('.resident-list')
  check('房间详情显示老人列表', await residentList.count() > 0, '未检测到 .resident-list')
  if (await residentList.count() > 0) {
    const residentText = await residentList.textContent()
    check('老人卡片包含姓名', /[^\d]\S/.test(residentText || ''), `实际: ${(residentText || '').slice(0, 100)}`)
  }

  // 环境数据（温度/湿度/CO₂/用电）
  check('房间详情包含温度', /°C/.test(bodyText || ''), `实际: ${(bodyText || '').slice(0, 120)}`)
  check('房间详情包含湿度', /%/.test(bodyText || ''), `实际: ${(bodyText || '').slice(0, 120)}`)
  check('房间详情包含CO₂', /ppm/.test(bodyText || ''), `实际: ${(bodyText || '').slice(0, 120)}`)
  check('房间详情包含用电', /kW/.test(bodyText || ''), `实际: ${(bodyText || '').slice(0, 120)}`)

  // 房间设备
  check('房间详情包含设备列表', /房间设备/.test(bodyText || ''), `实际: ${(bodyText || '').slice(0, 120)}`)

  // ---------- 10. 返回楼层 ----------
  console.log('\n─'.repeat(60))
  console.log('10. 返回楼层视图')
  const backBtn = page.locator('.detail-panel .panel-title .link-btn')
  check('房间详情页有“返回楼层”按钮', await backBtn.count() > 0)
  await backBtn.first().click()
  await page.waitForTimeout(500)
  const roomDetailTitle2 = page.locator('.detail-panel .panel-title h2')
  const titleAfterBack = await roomDetailTitle2.textContent()
  check('返回后房间详情标题不再是房间号', !/A-1\d\d/.test(titleAfterBack || ''), `实际: ${titleAfterBack}`)

  // ---------- 11. 房顶信息弹窗（预留接口）----------
  console.log('\n─'.repeat(60))
  console.log('11. 房顶信息弹窗（预留接口）')
  // 先回到楼栋视图（屋顶信息按钮只在楼栋详情里）
  await page.locator('text=颐养公寓 A 座').first().click()
  await page.waitForTimeout(600)
  const roofBtn = page.locator('button:has-text("屋顶信息")')
  check('楼栋详情面板包含“屋顶信息”按钮', await roofBtn.count() > 0)
  await roofBtn.first().click()
  await page.waitForTimeout(500)
  const modal = page.locator('.modal-mask, .modal-card')
  check('点击后房顶信息弹窗出现', await modal.count() > 0)
  if (await modal.count() > 0) {
    const modalText = await modal.first().textContent()
    check('弹窗包含屋顶相关信息', /屋顶|面积|材料|巡检/.test(modalText || ''), `实际: ${(modalText || '').slice(0, 100)}`)
    // 关闭弹窗
    await page.locator('.modal-card .link-btn').first().click()
    await page.waitForTimeout(300)
  }

  // ---------- 12. 业务模块面板 ----------
  console.log('\n─'.repeat(60))
  console.log('12. 业务模块面板')
  const moduleChecks = [
    ['健康监测', /异常体征名单|7 日心率趋势/],
    ['安全守护', /实时告警流|重点关怀名单/],
    ['生活服务', /今日餐单与订餐|活动排期/],
    ['运营分析', /12 个月入住率趋势|收入结构/],
  ]
  for (const [name, pattern] of moduleChecks) {
    const btn = page.locator(`button:has-text("${name}")`).first()
    await btn.click()
    await page.waitForTimeout(450)
    const panel = page.locator('.module-panel')
    check(`切换到「${name}」后面板出现`, (await panel.count()) > 0 && (await panel.isVisible()))
    const text = await panel.textContent()
    check(`「${name}」模块内容完整`, pattern.test(text || ''), `实际: ${(text || '').slice(0, 80)}`)
  }
  const liveText = (await page.locator('.mod-live').first().textContent()) || ''
  check('模块数据接后端实时同步', /后端实时|连接中断/.test(liveText), `实际: ${liveText.trim()}`)
  await page.locator('.mod-close').first().click()
  await page.waitForTimeout(300)
  check('返回 3D 后模块面板关闭', (await page.locator('.module-panel').count()) === 0)

  // ---------- 13. JS 错误检查 ----------
  console.log('\n─'.repeat(60))
  console.log('13. 页面 JS 错误检查')
  check('页面无未捕获 JS 错误', jsErrors.length === 0, jsErrors.length > 0 ? jsErrors.slice(0, 3).join('; ') : '')

  // ---------- 结果 ----------
  await browser.close()

  console.log('\n' + '='.repeat(60))
  console.log('--- 测试结果 ---')
  console.log(`通过: ${passed}  /  失败: ${failed}  /  总计: ${passed + failed}`)
  if (failed === 0) {
    console.log('ALL PASS ✅')
    process.exit(0)
  } else {
    console.log(`FAILED: ${failed} 项 ❌`)
    console.log('\n失败明细：')
    for (const r of results) {
      if (r.status === 'FAIL') console.log(`  - ${r.name}: ${r.detail}`)
    }
    process.exit(1)
  }
}

main().catch((err) => {
  console.error('测试脚本异常终止：', err)
  process.exit(1)
})
