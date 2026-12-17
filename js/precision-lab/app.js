import * as THREE from 'three'
import { buildParametricModel } from './src/parametric-model.js'

const GATE = window.__GATE__ || { pass: false, gates: [] }
const A3 = window.__A3__ || null

// 契约与门禁数据填充（组件映射 B1 component_tree）
function fillContract() {
  const el = document.getElementById('contract-rows')
  const c = window.__CONTRACT__
  const rows = c.key_dimensions.map(d => [d.name || d.id, `${d.nominal}${c.unit || 'mm'}`])
  rows.push(['面数', String(window.__FACES__ ?? '-')], ['体积', `${window.__VOLUME__ ?? '-'} mm³`])
  el.innerHTML = rows.map(([k, v]) => `<div class="row"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')
}
function fillGates() {
  const t = document.getElementById('gate-table')
  const badge = document.getElementById('gate-badge')
  const gates = (GATE.gates || [])
  t.innerHTML = gates.length
    ? gates.map(g => `<div class="row"><span class="k">${g.metric}</span><span class="v ${g.pass ? 'ok' : 'bad'}">${g.pass ? 'PASS' : 'FAIL'} · ${g.actual}</span></div>`).join('')
    : '<div class="row empty"><span class="k">暂无数据</span></div>'
  const passed = gates.filter(g => g.pass).length
  document.getElementById('gate-text').textContent = `${passed}/${gates.length} 门禁通过`
  badge.dataset.state = GATE.pass ? 'active' : 'default'
  badge.classList.toggle('ok', !!GATE.pass)
}
function fillMetrics(data) {
  document.getElementById('metric-tiles').innerHTML = [
    { label: 'FPS', value: data.fps ?? '--', unit: '' },
    { label: '面数', value: data.faces ?? '--', unit: '' },
    { label: '显存', value: data.vramMB ?? '--', unit: 'MB' },
  ].map(m => `<div class="tile" id="tile-${m.label === 'FPS' ? 'fps' : m.label === '面数' ? 'faces' : 'vram'}"><div class="label">${m.label}</div><div class="value">${m.value}${m.unit}</div></div>`).join('')
}

// 3D 场景
const canvas = document.getElementById('canvas-3d')
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x111c30)
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000)
const model = buildParametricModel(window.__CONTRACT__)
scene.add(model)
scene.add(new THREE.AmbientLight(0xffffff, 1.5))
const dir = new THREE.DirectionalLight(0xffffff, 2.2)
dir.position.set(120, 180, 200)
scene.add(dir)

// 前面板位于 z=-D/2（带孔），故正视/轴测相机置于 -Z 侧
const VIEWS = {
  iso: [180, 130, -220], front: [0, 0, -420], back: [0, 0, 420],
  left: [-420, 0, 0], top: [0, 420, 0.01],
}
function setView(name) {
  const v = VIEWS[name] || VIEWS.iso
  camera.position.set(...v)
  camera.lookAt(0, 0, 0)
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
}
function resize() {
  const rect = canvas.parentElement.getBoundingClientRect()
  renderer.setSize(rect.width, rect.height, false)
  camera.aspect = rect.width / rect.height
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
}

// 交互状态：hover / active / loading / empty / error 由规范驱动
document.querySelectorAll('.chip[data-state]').forEach((el) => {
  el.addEventListener('click', () => {
    document.querySelectorAll('.chip[data-state]').forEach(c => { if (c.dataset.state !== 'loading') c.dataset.state = 'default' })
    el.dataset.state = 'active'
  })
})
document.querySelectorAll('.vbtn').forEach(btn => btn.addEventListener('click', () => {
  document.querySelectorAll('.vbtn').forEach(b => b.classList.remove('active'))
  btn.classList.add('active')
  setView(btn.dataset.view)
}))

let frames = 0, lastT = performance.now(), fps = 0
function tick() {
  frames++
  const now = performance.now()
  if (now - lastT >= 1000) { fps = Math.round(frames * 1000 / (now - lastT)); frames = 0; lastT = now; document.getElementById('fps').textContent = `FPS: ${fps}` }
  renderer.render(scene, camera)
  requestAnimationFrame(tick)
}
window.addEventListener('resize', resize)
resize(); setView('iso'); tick()
fillGates(); fillMetrics({})
// 暴露给验收脚本
window.__LAB__ = { renderer, scene, camera, model, setView, fillMetrics, getFPS: () => fps }
window.dispatchEvent(new Event('lab-ready'))
