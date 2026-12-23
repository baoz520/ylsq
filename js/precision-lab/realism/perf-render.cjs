// 渲染统计探针：draw call / 三角形 / 各阶段耗时
const { chromium } = require('playwright')
const fs = require('fs')
const path = require('path')
const OUT = __dirname

;(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
    args: ['--no-sandbox'],
  })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.setDefaultTimeout(120000)
  await page.goto('http://127.0.0.1:5174/?debug=1', { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  if (await page.locator('input[name="password"]').count()) {
    await page.locator('input[name="password"]').fill('12345')
    await page.locator('button.login-submit').first().click()
    await page.waitForTimeout(3000)
  }
  await page.waitForTimeout(2500)
  await page.evaluate(() => window.__YLSQ_DEBUG__?.inspector?.disable?.())

  const stats = await page.evaluate(() => {
    const r = window.__YLSQ_DEBUG__.renderer
    const scene = window.__YLSQ_DEBUG__.scene
    const cam = window.__YLSQ_DEBUG__.camera
    r.info.autoReset = false
    let meshes = 0, castShadow = 0, multiMat = 0
    const mats = new Set(), geos = new Set()
    scene.traverse((o) => {
      if (!o.isMesh) return
      meshes++
      if (o.castShadow) castShadow++
      if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; if (ms.length > 1) multiMat++; ms.forEach(m => mats.add(m.uuid)) }
      if (o.geometry) geos.add(o.geometry.uuid)
    })
    const memory = { ...r.info.memory }

    // 1) 带阴影刷新的完整一帧
    r.info.reset()
    r.shadowMap.needsUpdate = true
    r.render(scene, cam)
    const fullFrame = { ...r.info.render }

    // 2) 常规帧（不重绘阴影贴图）
    r.info.reset()
    r.render(scene, cam)
    const steadyFrame = { ...r.info.render }
    r.info.autoReset = true

    // 3) 单帧耗时：带阴影刷新 / 不带阴影刷新
    const t0 = performance.now()
    for (let i = 0; i < 8; i++) { r.shadowMap.needsUpdate = true; r.render(scene, cam) }
    const fullMs = +((performance.now() - t0) / 8).toFixed(2)
    const t1 = performance.now()
    for (let i = 0; i < 8; i++) r.render(scene, cam)
    const steadyMs = +((performance.now() - t1) / 8).toFixed(2)

    return {
      fullFrame, steadyFrame, fullMs, steadyMs, memory, meshes, castShadow, materials: mats.size, geometries: geos.size, multiMat,
      pixelRatio: r.getPixelRatio(), size: [r.domElement.width, r.domElement.height], shadowEnabled: r.shadowMap.enabled,
      shadowAutoUpdate: r.shadowMap.autoUpdate,
    }
  })

  const out = stats
  fs.writeFileSync(path.join(OUT, 'perf-render.json'), JSON.stringify(out, null, 2))
  console.log(JSON.stringify(out, null, 2))
  await browser.close()
})()
