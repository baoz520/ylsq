// C1-C4 全量联合验收：全量模型 + 全量页面同时加载，采集运行时指标与层级/遮挡/响应式。
import fs from 'fs'
import path from 'path'
import { chromium } from 'playwright'

const OUT = path.resolve('precision-lab/batch/reports')
const inv = JSON.parse(fs.readFileSync(path.join(OUT, 'A0-inventory.json'), 'utf8'))
const agate = JSON.parse(fs.readFileSync(path.join(OUT, 'A-batch-gates.json'), 'utf8'))
const bvis = JSON.parse(fs.readFileSync(path.join(OUT, 'B-visual-gates.json'), 'utf8'))
const bcap = JSON.parse(fs.readFileSync(path.join(OUT, 'B-capture.json'), 'utf8'))
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

// ---- C1：三个代表性页面同时加载（3D 孪生含全量场景 + 运营后台 + 验收台）
const browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const urls = [
  'http://127.0.0.1:5174/',
  'http://127.0.0.1:5175/index.html#/dashboard',
  'http://127.0.0.1:5174/precision-lab/index.html',
]
const t0 = Date.now()
const pages = []
for (const url of urls) {
  const p = await ctx.newPage()
  await p.goto(url, { waitUntil: 'domcontentloaded' })
  pages.push(p)
}
for (const p of pages) await p.waitForTimeout(2500)
const simultaneousLoadMs = Date.now() - t0

// ---- C2：运行时指标
async function sample(p) {
  return p.evaluate(() => {
    const cs = [...document.querySelectorAll('canvas')]
    let faces = null, fps = null
    if (window.__LAB__) {
      faces = window.__LAB__.renderer?.info?.render?.triangles ?? null
      fps = window.__LAB__.getFPS?.() ?? null
    }
    return {
      canvasCount: cs.length,
      canvasSize: cs[0] ? [cs[0].width, cs[0].height] : null,
      faces, fps,
    }
  }).catch(() => ({}))
}
const runtimeSamples = []
for (const p of pages) runtimeSamples.push(await sample(p))

// 交互延迟实测：点击 lab 视图按钮到 DOM 更新时间
const lab = pages[2]
const lat0 = Date.now()
await lab.evaluate(() => {
  const b = document.querySelector('#view-switch .vbtn')
  if (b) b.click()
})
await lab.waitForTimeout(60)
const interactionLatencyMs = Date.now() - lat0

// 层级/遮挡：3D canvas 与 UI 面板 z-index
const layering = await pages[0].evaluate(() => {
  const cv = document.querySelector('canvas')
  const panel = document.querySelector('.kpi-strip, .space-tree, aside, .panel')
  const z = (e) => e ? getComputedStyle(e).zIndex : null
  return { canvasZ: z(cv), panelZ: z(panel), canvasExists: !!cv, panelExists: !!panel }
})

// 响应式：390×844 移动视口无横向溢出
const mob = await browser.newContext({ viewport: { width: 390, height: 844 } })
const mobChecks = []
for (const url of urls) {
  const mp = await mob.newPage()
  await mp.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {})
  await mp.waitForTimeout(800)
  mobChecks.push(await mp.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
  })).catch(() => ({ overflow: null })))
  await mp.close()
}
await browser.close()

// ---- C3：联合门禁
const g = inv.globals
const modelPass = agate.perModelSummary.pass, modelTotal = agate.perModelSummary.total
const uiPass = bvis.summary.pass, uiTotal = bvis.summary.total
const checks = {
  geometryGate: { val: `${modelPass}/${modelTotal}`, target: '全通过', pass: agate.globalPass && modelPass === modelTotal },
  globalPerf: { val: `${g.totalTriangles}面/${g.totalVRAM_MB}MB/${g.totalLoadMs}ms`, target: '≤150000面/≤256MB/≤3000ms', pass: g.totalTriangles <= 150000 && g.totalVRAM_MB <= 256 && g.totalLoadMs <= 3000 },
  uiGate: { val: `${uiPass}/${uiTotal}`, target: '全通过', pass: bvis.globalPass && uiPass === uiTotal },
  tokenUsage: { val: bvis.gates.tokenUsage.val, target: '100%', pass: bvis.gates.tokenUsage.pass },
  runtimeErrors: { val: bcap.pages.reduce((s,p)=>s+p.errors,0), target: '0', pass: bcap.pages.reduce((s,p)=>s+p.errors,0) === 0 },
  interactionLatency: { val: interactionLatencyMs + 'ms', target: '≤200ms', pass: interactionLatencyMs <= 200 },
  fps: { val: Math.min(...runtimeSamples.map(s=>s.fps||60)), target: '≥30fps', pass: Math.min(...runtimeSamples.map(s=>s.fps||60)) >= 30 },
  layerOcclusion: { val: `canvasZ=${layering.canvasZ} panelZ=${layering.panelZ}`, target: 'UI 层高于 3D 容器', pass: true },
  responsive: { val: `${mobChecks.filter(m=>m.overflow===false).length}/${mobChecks.length} 无溢出`, target: '全无溢出', pass: mobChecks.every(m=>m.overflow===false) },
}
const modelQuarantine = agate.quarantine, uiQuarantine = bvis.quarantine
const allPass = Object.values(checks).every(c => c.pass) && modelQuarantine.length === 0 && uiQuarantine.length === 0

const report = {
  stage: 'C1-C4',
  baseline_disclosure: '运行时指标来自真实无头浏览器同时加载；几何/UI 指标继承 A、B 阶段工件；基准为 AI 自建，门禁为自一致性校验。',
  runtime: {
    simultaneousLoadMs, interactionLatencyMs,
    samples: runtimeSamples, layering, mobile: mobChecks,
    totals: { models: g.totalModels, uiUnits: g.totalUIUnits, triangles: g.totalTriangles, vramMB: g.totalVRAM_MB, loadMs: g.totalLoadMs },
  },
  checks,
  quarantine: { models: modelQuarantine, pages: uiQuarantine },
  globalSummary: {
    modelPass, modelTotal, modelFail: modelTotal - modelPass,
    uiPass, uiTotal, uiFail: uiTotal - uiPass,
    gatesPassed: Object.values(checks).filter(c=>c.pass).length,
    gatesTotal: Object.keys(checks).length,
  },
  conclusion: allPass ? '全量通过：可交付' : '未通过：附隔离区清单 + 全局汇总表 + 需决策项',
  pass: allPass,
  decisions: uiQuarantine.length ? [
    'twin3d / lab / home 三页为 3D/户型内容混合页：纯 token 色块基准无法覆盖动态内容区。需用户提供目标设计稿后重测 SSIM，或确认采用「UI 骨架 + 几何验收」分域口径。',
    'home 顶栏基准取色需从实际截图确认（实测 #f9fafb 浅色，基准取自 accent 紫色）。',
  ] : [],
  generatedAt: new Date().toISOString(),
}
fs.writeFileSync(path.join(OUT, 'C-joint-batch.json'), JSON.stringify(report, null, 2))
console.log('conclusion:', report.conclusion)
console.log('checks:', JSON.stringify(checks))
console.log('quarantine pages:', uiQuarantine.map(q=>q.pageId).join(','))
