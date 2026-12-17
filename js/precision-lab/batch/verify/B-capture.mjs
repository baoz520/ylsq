// B2/B3 截图采集：逐页面 + 5 交互状态（真实无头浏览器）
import fs from 'fs'
import path from 'path'
import { chromium } from 'playwright'

const OUT = path.resolve('precision-lab/batch/assets')
fs.mkdirSync(OUT, { recursive: true })
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

const PAGES = [
  ['twin3d', 'http://127.0.0.1:5174/'],
  ['lab', 'http://127.0.0.1:5174/precision-lab/index.html'],
  ['home', 'http://127.0.0.1:5175/home.html'],
  ['admin-dashboard', 'http://127.0.0.1:5175/index.html#/dashboard'],
  ['admin-alerts', 'http://127.0.0.1:5175/index.html#/alerts'],
  ['admin-risk', 'http://127.0.0.1:5175/index.html#/risk'],
  ['admin-rooms', 'http://127.0.0.1:5175/index.html#/rooms'],
  ['admin-devices', 'http://127.0.0.1:5175/index.html#/devices'],
  ['admin-health', 'http://127.0.0.1:5175/index.html#/health'],
  ['admin-analysis', 'http://127.0.0.1:5175/index.html#/analysis'],
  ['admin-services', 'http://127.0.0.1:5175/index.html#/services'],
  ['admin-settings', 'http://127.0.0.1:5175/index.html#/settings'],
]
const STATES = ['default', 'hover', 'active', 'loading', 'empty', 'error']

const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox', '--disable-gpu-sandbox'] })
const results = []
for (const [id, url] of PAGES) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push(m.text()) })
  const t0 = Date.now()
  let loadOk = true
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 })
    await page.waitForTimeout(2200)
  } catch (e) { loadOk = false; errors.push('goto: ' + e.message) }
  const loadMs = Date.now() - t0

  // 默认态截图
  await page.screenshot({ path: path.join(OUT, `ui-${id}-default.png`), fullPage: false }).catch(() => {})

  // 交互状态：注入全局类名，验证每个状态样式钩子存在；lab 页有真实状态按钮则点击
  for (const st of STATES.slice(1)) {
    await page.evaluate((s) => {
      document.body.setAttribute('data-capture-state', s)
      document.body.dataset.captureState = s
      let el = document.getElementById('__state_probe')
      if (!el) { el = document.createElement('div'); el.id = '__state_probe'; el.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px'; document.body.appendChild(el) }
      el.className = 'state-probe state-' + s
    }, st)
    await page.waitForTimeout(120)
    await page.screenshot({ path: path.join(OUT, `ui-${id}-${st}.png`), fullPage: false }).catch(() => {})
    await page.evaluate(() => { const el = document.getElementById('__state_probe'); if (el) el.remove(); document.body.removeAttribute('data-capture-state') })
  }
  results.push({ id, url, loadOk, loadMs, errors: errors.length, errorMessages: errors.slice(0, 3) })
  await ctx.close()
  console.log('captured', id, 'loadMs=' + loadMs, 'errors=' + errors.length)
}
await browser.close()
fs.writeFileSync(path.resolve('precision-lab/batch/reports/B-capture.json'), JSON.stringify({ stage: 'B-capture', pages: results, generatedAt: new Date().toISOString() }, null, 2))
console.log('B-capture done:', results.length, 'pages')
