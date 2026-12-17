import { chromium } from 'playwright'
const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader'] })
const p = await b.newPage({ viewport: { width: 1280, height: 860 } })
const e=[]; p.on('console',m=>{if(m.type()==='error')e.push(m.text())}); p.on('pageerror',x=>e.push('PE:'+x.message))
await p.goto('http://localhost:5174/', {waitUntil:'networkidle', timeout:25000}); await p.waitForTimeout(1600)
// 选 A 座 1F 展开房间
await p.locator('.floor-row').first().click()
await p.waitForTimeout(1200)
const chips = await p.locator('.room-chip').allInnerTexts()
console.log('chips count:', chips.length)
console.log('chips:', chips.join(','))
// 截图空间树面板
await p.locator('.space-tree').screenshot({ path: 'D:/ylsq/js/_tree.png' })
console.log('err', e.filter(x=>!x.includes('favicon')).length)
await b.close()