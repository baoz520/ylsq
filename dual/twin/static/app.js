import * as THREE from './assets/vendor/three.module.js'

const $ = (s) => document.querySelector(s)
const API = (p) => `/twin/api${p}`

async function api(path, options = {}) {
  const res = await fetch(API(path), { credentials: 'same-origin', ...options })
  let data = {}
  try { data = await res.json() } catch (_) {}
  if (res.status === 401 || res.status === 403) {
    $('#app').classList.add('hidden'); $('#login').classList.remove('hidden')
    throw new Error('unauthorized')
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

function table(rows, cols) {
  if (!rows.length) return '<p class="hint">暂无数据</p>'
  return `<table><thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r =>
    `<tr>${cols.map(c => `<td>${r[c] ?? '-'}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}

function initScene() {
  const canvas = $('#scene')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setClearColor(0x081226, 1)
  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x081226, 140, 320)
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 1000)
  camera.position.set(92, 78, 118)
  camera.lookAt(0, 0, 0)

  scene.add(new THREE.AmbientLight(0x93c5fd, 1.1))
  const sun = new THREE.DirectionalLight(0xffffff, 1.4)
  sun.position.set(60, 120, 40)
  scene.add(sun)

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220),
    new THREE.MeshStandardMaterial({ color: 0x123827, roughness: 1 }))
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)
  const grid = new THREE.GridHelper(220, 22, 0x1e6b50, 0x164536)
  grid.position.y = 0.05
  scene.add(grid)

  const defs = [
    ['A', -52, -46, 0x34d399], ['B', 50, -46, 0x34d399],
    ['C', -70, 68, 0xf87171], ['F', -28, 68, 0xf87171], ['G', -70, -10, 0xf87171],
    ['D', 60, -12, 0x94a3b8], ['E', 44, 23, 0x94a3b8],
  ]
  const group = new THREE.Group()
  defs.forEach(([id, x, z, color]) => {
    const body = new THREE.Mesh(new THREE.BoxGeometry(28, 14, 14),
      new THREE.MeshStandardMaterial({ color, roughness: .72, metalness: .08 }))
    body.position.set(x, 7, z)
    group.add(body)
    const roof = new THREE.Mesh(new THREE.BoxGeometry(30, 1.4, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: .9 }))
    roof.position.set(x, 14.7, z)
    group.add(roof)
  })
  scene.add(group)

  const deviceGeo = new THREE.SphereGeometry(1.2, 12, 8)
  const onlineMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee })
  const offlineMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
  ;[[-45, -42], [-66, 64], [56, -10], [40, 27]].forEach(([x, z], i) => {
    const d = new THREE.Mesh(deviceGeo, i === 3 ? offlineMat : onlineMat)
    d.position.set(x, 18, z)
    scene.add(d)
  })

  function resize() {
    const w = canvas.clientWidth || 600, h = canvas.clientHeight || 330
    if (canvas.width !== w * devicePixelRatio || canvas.height !== h * devicePixelRatio) {
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
  }
  function loop() {
    resize()
    group.rotation.y = Math.sin(Date.now() / 12000) * 0.025
    renderer.render(scene, camera)
    requestAnimationFrame(loop)
  }
  loop()
}

function drawChart(rows) {
  const svg = $('#chart')
  if (!rows.length) return
  const values = rows.map(r => Number(r.value))
  const lo = Math.min(...values) - .4, hi = Math.max(...values) + .4
  const pts = values.map((v, i) => `${(i / (values.length - 1 || 1) * 580 + 10).toFixed(1)},${(160 - (v - lo) / (hi - lo) * 130).toFixed(1)}`).join(' ')
  svg.innerHTML = `<polyline points="${pts}" fill="none" stroke="#22d3ee" stroke-width="2"/>
    <text x="10" y="18" fill="#8ba0bd" font-size="11">${lo.toFixed(1)}°C</text>
    <text x="10" y="176" fill="#8ba0bd" font-size="11">${hi.toFixed(1)}°C</text>`
}

async function load() {
  try {
    const [ov, devices, series, assets, events, iso, inst] = await Promise.all([
      api('/overview'), api('/devices'), api('/series'), api('/render-assets'),
      api('/config-events'), api('/isolation'), api('/instances'),
    ])
    $('#kpis').innerHTML = [
      ['实例', ov.instances], ['设备', ov.devices], ['在线', ov.online],
      ['时序点', ov.series], ['渲染资产', ov.assets], ['配置事件', ov.events],
    ].map(([k, v]) => `<div class="kpi"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')
    $('#devices').innerHTML = table(devices.rows.map(r => ({ ...r,
      status: `<span class="status-${r.status}">${r.status}</span>` })), ['device_id', 'name', 'type', 'status', 'last_seen'])
    drawChart(series.rows)
    $('#assets').innerHTML = table(assets.rows, ['asset_key', 'uri', 'format', 'checksum'])
    $('#events').innerHTML = table(events.rows, ['event_id', 'event_type', 'source', 'signature_valid', 'received_at'])
    $('#isolation').textContent = JSON.stringify({ ...iso, instanceConfig: JSON.parse(inst.rows[0]?.config_json || '{}') }, null, 2)
    $('#sceneConfig').textContent = `refresh=${JSON.parse(inst.rows[0]?.config_json || '{}').refresh_interval || 15}s`
    $('#deviceTime').textContent = new Date().toLocaleTimeString('zh-CN')
  } catch (e) { if (e.message !== 'unauthorized') console.error(e) }
}

$('#loginForm').onsubmit = async (e) => {
  e.preventDefault()
  const f = new FormData(e.target)
  $('#loginMsg').textContent = ''
  try {
    const res = await fetch('/twin/api/auth/login', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: f.get('username'), password: f.get('password') }) })
    const d = await res.json()
    if (!res.ok) throw new Error(d.error || '登录失败')
    $('#app').classList.remove('hidden'); $('#login').classList.add('hidden')
    initScene(); load()
  } catch (err) { $('#loginMsg').textContent = err.message }
}
$('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); location.reload() }
setInterval(() => { const c = $('#clock'); if (c) c.textContent = new Date().toLocaleTimeString('zh-CN') }, 1000)

api('/me').then(() => { $('#app').classList.remove('hidden'); $('#login').classList.add('hidden'); initScene(); load() }).catch(() => {})
