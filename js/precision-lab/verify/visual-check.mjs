import { chromium } from 'playwright'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(here, '..')
const URL = 'http://127.0.0.1:5174/precision-lab/index.html'

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
const errors = []
page.on('pageerror', e => errors.push(String(e)))
page.on('console', m => { if (m.type() === 'error') errors.push('console:' + m.text()) })

const t0 = Date.now()
await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForFunction(() => window.__LAB__ && document.querySelectorAll('#gate-table .row').length > 0, null, { timeout: 30000 })
const loadMs = Date.now() - t0

// 四视图渲染（A3 要求）
for (const v of ['iso', 'front', 'back', 'left', 'top']) {
  await page.evaluate((view) => window.__LAB__.setView(view), v)
  await page.waitForTimeout(120)
  await page.locator('#viewport').screenshot({ path: path.join(ROOT, `assets/view-${v}.png`) })
}
await page.evaluate(() => window.__LAB__.setView('iso'))

// 交互状态截图
await page.screenshot({ path: path.join(ROOT, 'assets/ui-default.png'), fullPage: true })
for (const state of ['hover', 'active', 'loading', 'empty', 'error']) {
  await page.evaluate((s) => {
    const el = document.querySelector(`.chip[data-state="${s}"]`)
    if (el) el.dataset.state = s
  }, state)
  await page.waitForTimeout(80)
  await page.screenshot({ path: path.join(ROOT, `assets/ui-${state}.png`), fullPage: true })
}
await page.evaluate(() => document.querySelectorAll('.chip[data-state]').forEach(c => c.dataset.state = 'default'))

// 运行时指标
const runtime = await page.evaluate(() => {
  const r = window.__LAB__.renderer
  const gl = r.getContext()
  const info = r.info
  // 显存估算：遍历几何体的 position/normal/uv/index 缓冲区字节数
  let bytes = 0
  window.__LAB__.scene.traverse((o) => {
    if (!o.isMesh) return
    const g = o.geometry
    for (const key of Object.keys(g.attributes)) {
      const attr = g.attributes[key]
      bytes += attr.array.byteLength
    }
    if (g.index) bytes += g.index.array.byteLength
  })
  return {
    faces: info.render.triangles,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
    drawCalls: info.render.calls,
    vramBytesEstimate: bytes,
    vramMB: +(bytes / 1024 / 1024).toFixed(3),
    fps: window.__LAB__.getFPS(),
    webgl: gl.getParameter(gl.VERSION),
  }
})
await page.waitForTimeout(1500)
runtime.fpsSteady = await page.evaluate(() => window.__LAB__.getFPS())

// 响应式测试
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
await mobile.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 })
await mobile.waitForFunction(() => window.__LAB__, null, { timeout: 30000 })
await mobile.screenshot({ path: path.join(ROOT, 'assets/ui-mobile-390x844.png'), fullPage: true })
const mobileOverflow = await mobile.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)

const report = {
  stage: 'C1-C2',
  baseline_note: '目标效果图为 AI 自建基准；视觉门禁为一致性校验，非用户提供设计稿。',
  loadMs,
  runtime,
  errors,
  mobile: { viewport: '390x844', horizontalOverflow: mobileOverflow, screenshot: 'assets/ui-mobile-390x844.png' },
  screenshots: ['view-iso', 'view-front', 'view-back', 'view-left', 'view-top', 'ui-default', 'ui-hover', 'ui-active', 'ui-loading', 'ui-empty', 'ui-error'],
}
fs.writeFileSync(path.join(ROOT, 'reports/C-runtime-report.json'), JSON.stringify(report, null, 2), 'utf8')
console.log(JSON.stringify({ loadMs, runtime, errors, mobileOverflow }, null, 2))
await browser.close()
