const { chromium } = require('playwright')
const path = require('path')

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1024x768', width: 1024, height: 768 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844 },
]

async function diag(p, url, label) {
  const out = []
  for (const v of VIEWPORTS) {
    await p.setViewportSize({ width: v.width, height: v.height })
    await p.goto(url, { waitUntil: 'networkidle' })
    await p.waitForTimeout(500)
    const pw = p.locator('input[name="password"]')
    if (await pw.count() && await pw.first().isVisible().catch(() => false)) {
      await pw.first().fill('12345')
      const btn = p.locator('button.login-submit').first()
      if (await btn.count() && await btn.isVisible()) await btn.click()
      else await p.locator('button[type="submit"]:visible').first().click()
      await p.waitForTimeout(2500)
    }
    const info = await p.evaluate(() => {
      const de = document.documentElement
      const bad = []
      const all = document.querySelectorAll('body *')
      for (const el of all) {
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) continue
        if (r.right > de.clientWidth + 2 || r.left < -2) {
          bad.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 40), right: Math.round(r.right), left: Math.round(r.left), w: Math.round(r.width) })
        }
      }
      return {
        docW: de.clientWidth, scrollW: de.scrollWidth,
        bodyW: document.body.scrollWidth,
        badCount: bad.length,
        bad: bad.sort((a, b) => b.right - a.right).slice(0, 6),
      }
    })
    out.push({ vp: v.name, ...info })
    const shot = path.join(__dirname, `resp-${label}-${v.name}.png`)
    await p.screenshot({ path: shot, fullPage: false })
  }
  return out
}

;(async () => {
  const b = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-sandbox'] })
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 } })
  const targets = [
    { label: 'twin', url: 'http://127.0.0.1:5174/' },
    { label: 'admin', url: 'http://127.0.0.1:5175/' },
  ]
  for (const t of targets) {
    try {
      const r = await diag(p, t.url, t.label)
      console.log('\n=== ' + t.label + ' ===')
      for (const x of r) console.log(`${x.vp}: scrollW=${x.scrollW}/${x.docW} body=${x.bodyW} overflow=${x.badCount}`, JSON.stringify(x.bad))
    } catch (e) { console.log(t.label, 'ERROR', e.message) }
  }
  await b.close()
})()
