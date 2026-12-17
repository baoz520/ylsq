const $ = (s) => document.querySelector(s)
const API = (p) => `/admin/api${p}`
let state = { view: 'overview' }

async function api(path, options = {}) {
  const res = await fetch(API(path), { credentials: 'same-origin', ...options })
  let data = {}
  try { data = await res.json() } catch (_) {}
  if (res.status === 401 || res.status === 403) {
    $('#app').classList.add('hidden')
    $('#login').classList.remove('hidden')
    throw new Error('unauthorized')
  }
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

function table(rows, columns) {
  if (!rows.length) return '<p class="hint">暂无数据</p>'
  const cols = columns || Object.keys(rows[0]).filter(k => !k.includes('hash') && !k.includes('token'))
  return `<table><thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map(r =>
    `<tr>${cols.map(c => `<td>${typeof r[c] === 'object' ? JSON.stringify(r[c]) : (r[c] ?? '-')}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}

const views = {
  overview: {
    title: '总览', sub: '后台管理面 · 不含孪生运行数据',
    render: async () => {
      const d = await api('/overview')
      return `<div class="cards">${Object.entries(d.counts).map(([k, v]) =>
        `<div class="card"><div class="k">${k}</div><div class="v">${v}</div></div>`).join('')}</div>
        <div class="panel"><h3>隔离声明</h3><p>数据源 A，仅保存账号、权限、数据源配置、资产元数据、审计日志与孪生配额。孪生实例与设备时序数据不在此库。</p></div>`
    }
  },
  accounts: { title: '账号', sub: 'system 字段决定账号归属', render: async () => table((await api('/accounts')).rows.filter(r => !r.password_hash), ['username', 'system', 'role', 'display_name', 'active', 'failed_attempts', 'locked_until']) },
  permissions: { title: '权限', sub: '角色授权矩阵', render: async () => table((await api('/permissions')).rows, ['role', 'permission']) },
  dataSources: { title: '数据源配置', sub: '逻辑连接与角色标签', render: async () => table((await api('/data-sources')).rows, ['name', 'system', 'role_label', 'db_path_masked', 'status']) },
  assets: { title: '资产元数据', sub: '模型/资产登记信息（不含运行网格）', render: async () => table((await api('/assets')).rows, ['asset_key', 'name', 'category', 'version', 'size_bytes', 'render_profile']) },
  quotas: { title: '孪生配额', sub: '下发给孪生的实例与设备上限', render: async () => table((await api('/quotas')).rows, ['instance_key', 'max_instances', 'max_devices', 'max_series_per_day']) },
  audit: { title: '登录审计', sub: '账号 / IP / 时间 / 结果 / 系统', render: async () => table((await api('/audit')).rows, ['system', 'username', 'ip', 'action', 'result', 'reason', 'created_at']) },
  events: {
    title: '配置事件', sub: '后台发布 → 孪生订阅消费（HTTP 签名事件，无共享表）',
    render: async () => {
      const d = await api('/config-events')
      return `<div class="panel"><h3>发布配置事件</h3><div class="row">
        <div><label>事件类型<select id="eventType"><option>config.updated</option><option>quota.updated</option><option>asset.published</option></select></label></div>
        <div><label>载荷 JSON<textarea id="payload" rows="3">{"refresh_interval":8}</textarea></label></div>
        <button class="primary" id="publish">发布到孪生</button></div><p class="hint" id="publishMsg"></p></div>
        <div class="panel"><h3>事件流水</h3>${table(d.rows, ['id', 'event_type', 'published_at', 'status', 'delivered_at'])}</div>`
    },
    after: () => {
      $('#publish').onclick = async () => {
        try {
          const payload = JSON.parse($('#payload').value || '{}')
          const r = await api('/config-events', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ eventType: $('#eventType').value, payload }) })
          $('#publishMsg').textContent = `${r.ok ? '已投递' : '投递失败'} · ${r.eventId} · HTTP ${r.status}`
          render()
        } catch (e) { $('#publishMsg').textContent = e.message }
      }
    }
  }
}

async function render() {
  const v = views[state.view]
  $('#viewTitle').textContent = v.title
  $('#viewSubtitle').textContent = v.sub
  try {
    const html = await v.render()
    $('#content').innerHTML = html
    if (v.after) v.after()
  } catch (e) { if (e.message !== 'unauthorized') $('#content').innerHTML = `<div class="panel">${e.message}</div>` }
}

$('#loginForm').onsubmit = async (e) => {
  e.preventDefault()
  const form = new FormData(e.target)
  $('#loginMsg').textContent = ''
  try {
    const res = await fetch('/admin/api/auth/login', { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: form.get('username'), password: form.get('password') }) })
    const d = await res.json()
    if (!res.ok) throw new Error(d.error || '登录失败')
    $('#userName').textContent = d.user.username
    $('#login').classList.add('hidden')
    $('#app').classList.remove('hidden')
    render()
  } catch (err) { $('#loginMsg').textContent = err.message }
}

$('#logout').onclick = async () => { await api('/auth/logout', { method: 'POST' }); location.reload() }
$('#nav').onclick = (e) => {
  const btn = e.target.closest('button[data-view]')
  if (!btn) return
  document.querySelectorAll('#nav button').forEach(b => b.classList.remove('active'))
  btn.classList.add('active')
  state.view = btn.dataset.view
  render()
}

api('/me').then(() => { $('#login').classList.add('hidden'); $('#app').classList.remove('hidden'); render() }).catch(() => {})
