/* ==========================================================================
   馨福颐养 · 运营后台
   原生 JS 单页应用：hash 路由 + Flask API + 自绘 SVG 图表
   ========================================================================== */

(() => {
  'use strict';

  // ------------------------------------------------------------------------
  // 常量与工具
  // ------------------------------------------------------------------------
  const STORAGE_KEY = 'xfyy-admin-settings-v1';
  const TOKEN_KEY = 'xfyy-admin-token';
  const DEFAULTS = {
    apiBase: 'http://127.0.0.1:5000',
    twinUrl: 'http://localhost:5174/',
    handler: '运营后台',
    coreInterval: 2,
    moduleInterval: 5,
    autoRefresh: true,
  };

  const INDIGO = '#0284c7';
  const INDIGO_SHADES = ['#0369a1', '#0284c7', '#0891b2', '#14b8a6', '#67e8f9'];
  const STATUS_FLOW = {
    '待处置': { next: '已派单', label: '派单' },
    '已派单': { next: '处理中', label: '开始处理' },
    '处理中': { next: '待复核', label: '提交复核' },
    '待复核': { next: '已闭环', label: '确认闭环' },
  };
  const CARE_TONES = { '全护理': 'indigo', '半自理': 'neutral', '自理': 'pos', '认知照护': 'indigo' };

  const nf = new Intl.NumberFormat('zh-CN');
  let chartSeq = 0;

  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[m]));

  const num = (value, digits = 0) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return '--';
    return digits > 0 ? n.toFixed(digits) : nf.format(Math.round(n));
  };

  const money = (value) => `¥${nf.format(Math.round(Number(value) || 0))}`;

  const pct = (part, total) => (total ? Math.round((part / total) * 100) : 0);

  const rateOf = (part, total) => (total ? Number(((part / total) * 100).toFixed(1)) : 0);

  const debounce = (fn, wait) => {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), wait);
    };
  };

  const nowTime = () => new Date().toLocaleTimeString('zh-CN', { hour12: false });

  const chip = (text, tone = 'neutral') => `<span class="chip ${tone}">${esc(text)}</span>`;

  const statusChip = (status) => {
    const tone = status === '已闭环' || status === '正常' || status === '已完成' || status === '在园'
      ? 'pos'
      : status === '待处置' || status === '部分离线'
        ? 'neg'
        : status === '已派单' || status === '处理中' || status === '进行中' || status === '待复核'
          ? 'indigo'
          : 'neutral';
    return chip(status || '未知', tone);
  };

  const levelChip = (level) => chip(level || '一般', level === '紧急' ? 'neg' : level === '重要' ? 'indigo' : 'neutral');

  const riskChip = (risk) => {
    if (risk === 'high') return chip('高风险', 'neg');
    if (risk === 'medium') return chip('需关注', 'indigo');
    return chip('平稳', 'pos');
  };

  const careChip = (care) => chip(care || '未评估', CARE_TONES[care] || 'neutral');

  const CATEGORY_TONES = { self: 'pos', dependent: 'neg', public: 'neutral' };
  const CATEGORY_LABELS = { self: '可自理', dependent: '不可自理', public: '公共服务' };
  const categoryChip = (category) => chip(CATEGORY_LABELS[category] || '未分类', CATEGORY_TONES[category] || 'neutral');

  const moneyWan = (value) => {
    const n = Number(value) || 0;
    return n >= 10000 ? `¥${(n / 10000).toFixed(1)} 万` : money(n);
  };

  const progressCell = (rate, label = `${rate}%`) => `
    <div class="progress">
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(0, Math.min(100, rate))}%"></div></div>
      <span>${esc(label)}</span>
    </div>`;

  const barList = (rows) => `
    <div class="bar-list">
      ${rows.map((row) => `
        <div class="bar-row">
          <span class="bar-label" title="${esc(row.label)}">${esc(row.label)}</span>
          <span class="bar-track"><span class="bar-fill ${row.soft ? 'soft' : ''}" style="width:${Math.max(0, Math.min(100, row.percent))}%"></span></span>
          <span class="bar-value">${esc(row.value)}</span>
        </div>`).join('')}
    </div>`;

  // ------------------------------------------------------------------------
  // 状态
  // ------------------------------------------------------------------------
  const loadSettings = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        ...DEFAULTS,
        ...saved,
        coreInterval: Math.min(60, Math.max(1, Number(saved.coreInterval) || DEFAULTS.coreInterval)),
        moduleInterval: Math.min(120, Math.max(3, Number(saved.moduleInterval) || DEFAULTS.moduleInterval)),
      };
    } catch (error) {
      return { ...DEFAULTS };
    }
  };

  const store = {
    kpi: null,
    alerts: null,
    buildings: null,
    modules: { safety: null, health: null, services: null, analysis: null },
    moduleAt: { safety: 0, health: 0, services: 0, analysis: 0 },
    rooms: null,
    risk: null,
    lastSync: '',
    connected: false,
    offlineNotified: false,
    filters: {
      alertStatus: '全部',
      deviceStatus: '全部',
      healthRisk: '全部',
      roomsBuilding: '全部',
      roomsCategory: 'all',
      roomsFloor: '全部',
      roomsQuery: '',
      roomsPage: 1,
      healthPage: 1,
      riskPeriod: 'today',
      riskType: '',
    },
    settings: loadSettings(),
  };

  let API_BASE = store.settings.apiBase.replace(/\/+$/, '');
  let route = 'dashboard';
  let coreBusy = false;
  let pollTimer = null;
  let lastModulePoll = 0;
  let currentUser = null;

  // ------------------------------------------------------------------------
  // 登录状态（运营后台系统）
  // ------------------------------------------------------------------------
  const getToken = () => {
    try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { return ''; }
  };
  const setToken = (token) => {
    try { localStorage.setItem(TOKEN_KEY, token); } catch (error) { /* 隐私模式忽略 */ }
  };
  const clearToken = () => {
    try { localStorage.removeItem(TOKEN_KEY); } catch (error) { /* 隐私模式忽略 */ }
  };

  function authHeaders() {
    const token = getToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  function showLogin(message = '') {
    clearToken();
    stopPolling();
    document.body.classList.add('auth-locked');
    const gate = document.getElementById('loginGate');
    const errorEl = document.getElementById('loginError');
    if (gate) gate.hidden = false;
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.hidden = !message;
    }
    const input = document.getElementById('loginUsername');
    if (input) setTimeout(() => input.focus(), 30);
  }

  function hideLogin() {
    const gate = document.getElementById('loginGate');
    if (gate) gate.hidden = true;
    document.body.classList.remove('auth-locked');
  }

  function setAdminUser() {
    const el = document.getElementById('adminUserName');
    if (el) el.textContent = currentUser?.displayName || currentUser?.username || '已登录';
  }

  async function loginRequest(username, password) {
    const response = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, system: 'admin' }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || data.error || `登录失败（HTTP ${response.status}）`);
      error.status = response.status;
      throw error;
    }
    setToken(data.token);
    return data.user;
  }

  async function logoutRequest() {
    try { await api('/api/auth/logout', { method: 'POST' }); } catch (error) { /* 令牌过期也继续退出 */ }
    clearToken();
  }

  async function handleLoginSubmit() {
    const usernameEl = document.getElementById('loginUsername');
    const passwordEl = document.getElementById('loginPassword');
    const errorEl = document.getElementById('loginError');
    const submitEl = document.querySelector('#loginForm .login-submit');
    const username = (usernameEl?.value || '').trim();
    const password = passwordEl?.value || '';

    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
    if (!username || !password) {
      if (errorEl) {
        errorEl.textContent = '请输入账号和密码';
        errorEl.hidden = false;
      }
      return;
    }

    if (submitEl) {
      submitEl.disabled = true;
      submitEl.dataset.label = submitEl.textContent;
      submitEl.textContent = '登录中…';
    }
    try {
      currentUser = await loginRequest(username, password);
      setAdminUser();
      hideLogin();
      if (passwordEl) passwordEl.value = '';
      await bootApp();
    } catch (error) {
      if (errorEl) {
        errorEl.textContent = error.message || '登录失败';
        errorEl.hidden = false;
      }
    } finally {
      if (submitEl) {
        submitEl.disabled = false;
        submitEl.textContent = submitEl.dataset.label || '登录后台';
      }
    }
  }

  // ------------------------------------------------------------------------
  // API
  // ------------------------------------------------------------------------
  async function api(path, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const headers = {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(options.headers || {}),
    };
    try {
      const response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        signal: controller.signal,
      });
      if (response.status === 401) {
        showLogin('登录状态已失效，请重新登录');
        throw new Error('登录已失效');
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timeout);
    }
  }

  function setConnected(ok) {
    const was = store.connected;
    store.connected = ok;
    if (ok) {
      store.lastSync = nowTime();
      store.offlineNotified = false;
    } else if (was && !store.offlineNotified) {
      store.offlineNotified = true;
      toast('后端连接中断，界面保留最近一次数据', 'error');
    }
    updateChrome();
  }

  // ------------------------------------------------------------------------
  // 数据加载
  // ------------------------------------------------------------------------
  async function loadCore() {
    if (coreBusy) return;
    coreBusy = true;
    try {
      const [kpi, alerts, buildings] = await Promise.all([
        api('/api/kpi'),
        api('/api/alerts'),
        api('/api/buildings/summary'),
      ]);
      store.kpi = kpi;
      store.alerts = alerts;
      store.buildings = buildings;
      setConnected(true);
    } catch (error) {
      setConnected(false);
      throw error;
    } finally {
      coreBusy = false;
    }
  }

  const MODULE_PATH = {
    safety: '/api/modules/safety',
    health: '/api/modules/health',
    services: '/api/modules/services',
    analysis: '/api/modules/analysis',
  };

  async function loadModule(name, force = false) {
    const ttl = Math.max(3, store.settings.moduleInterval) * 1000;
    if (!force && store.modules[name] && Date.now() - store.moduleAt[name] < ttl) return;
    try {
      const data = await api(MODULE_PATH[name]);
      store.modules[name] = data;
      store.moduleAt[name] = Date.now();
      setConnected(true);
    } catch (error) {
      setConnected(false);
      throw error;
    }
  }

  async function loadRooms(force = false) {
    if (store.rooms && !force) return;
    try {
      store.rooms = await api('/api/rooms');
      setConnected(true);
    } catch (error) {
      setConnected(false);
      throw error;
    }
  }

  async function loadRisk() {
    try {
      const qs = new URLSearchParams();
      qs.set('period', store.filters.riskPeriod || 'today');
      if (store.filters.riskType) qs.set('type', store.filters.riskType);
      const data = await api(`/api/risk/heatmap?${qs.toString()}`);
      store.risk = Array.isArray(data) ? data : [];
      setConnected(true);
    } catch (error) {
      store.risk = [];
      setConnected(false);
      throw error;
    }
  }

  const NEEDS = {
    dashboard: ['core', 'safety', 'analysis'],
    alerts: ['core', 'safety'],
    rooms: ['core', 'rooms'],
    devices: ['safety'],
    health: ['health'],
    services: ['services'],
    analysis: ['core', 'analysis'],
    risk: ['risk'],
    settings: [],
  };

  async function loadRoute(force = false) {
    const needs = NEEDS[route] || [];
    const tasks = [];
    if (needs.includes('core')) tasks.push(loadCore());
    if (needs.includes('rooms')) tasks.push(loadRooms(force));
    if (needs.includes('risk')) tasks.push(loadRisk());
    ['safety', 'health', 'services', 'analysis'].forEach((name) => {
      if (needs.includes(name)) tasks.push(loadModule(name, force));
    });
    try {
      await Promise.all(tasks);
    } catch (error) {
      // 状态栏已提示，渲染层使用空状态兜底
    }
    render();
  }

  // ------------------------------------------------------------------------
  // 顶栏 / 侧栏状态
  // ------------------------------------------------------------------------
  function updateChrome() {
    const connected = store.connected;
    const railDot = document.getElementById('railDot');
    const railStatus = document.getElementById('railStatus');
    const railApi = document.getElementById('railApi');
    const livePill = document.getElementById('livePill');
    const liveText = document.getElementById('liveText');
    const syncText = document.getElementById('syncText');
    const badge = document.getElementById('railAlertBadge');
    const twinLink = document.getElementById('twinLink');

    if (railDot) railDot.classList.toggle('off', !connected);
    if (railStatus) railStatus.textContent = connected ? '后端已连接' : (store.kpi ? '后端连接中断' : '正在连接…');
    if (railApi) railApi.textContent = API_BASE.replace(/^https?:\/\//, '');
    if (livePill) livePill.classList.toggle('off', !connected);
    if (liveText) liveText.textContent = connected ? '实时同步' : (store.kpi ? '连接中断' : '正在连接');
    if (syncText) syncText.textContent = store.lastSync || '--:--:--';
    if (badge) {
      const count = store.kpi ? Number(store.kpi.openAlerts) || 0 : 0;
      badge.textContent = String(count);
      badge.hidden = count <= 0;
    }
    if (twinLink && store.settings.twinUrl) twinLink.href = store.settings.twinUrl;
  }

  function toast(message, tone = 'ok') {
    const root = document.getElementById('toastRoot');
    if (!root) return;
    const node = document.createElement('div');
    node.className = `toast ${tone}`;
    node.innerHTML = `<span class="toast-dot"></span><span>${esc(message)}</span>`;
    root.appendChild(node);
    while (root.children.length > 3) root.removeChild(root.firstElementChild);
    setTimeout(() => {
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      setTimeout(() => node.remove(), 180);
    }, 3200);
  }

  // ------------------------------------------------------------------------
  // 轮询
  // ------------------------------------------------------------------------
  function stopPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  function isEditing() {
    const el = document.activeElement;
    return !!el && el.closest('#view') && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName);
  }

  function startPolling() {
    stopPolling();
    if (!store.settings.autoRefresh) { updateChrome(); return; }
    pollTimer = setInterval(async () => {
      if (document.hidden) return;
      const needs = NEEDS[route] || [];
      const modulesDue = Date.now() - lastModulePoll >= Math.max(3, store.settings.moduleInterval) * 1000;
      try {
        if (needs.includes('core')) await loadCore();
        if (modulesDue) {
          const moduleNeeds = ['safety', 'health', 'services', 'analysis'].filter((name) => needs.includes(name));
          await Promise.all(moduleNeeds.map((name) => loadModule(name, true)));
          if (moduleNeeds.length) lastModulePoll = Date.now();
        }
        updateChrome();
        if (!isEditing()) render();
      } catch (error) {
        updateChrome();
      }
    }, Math.max(1, store.settings.coreInterval) * 1000);
  }

  function rerenderKeepFocus() {
    const el = document.activeElement;
    const focusKey = el && el.dataset ? el.dataset.focus : null;
    const caret = el && typeof el.selectionStart === 'number' ? el.selectionStart : null;
    render();
    if (!focusKey) return;
    const next = document.querySelector(`[data-focus="${focusKey}"]`);
    if (!next) return;
    next.focus();
    if (caret != null && typeof next.setSelectionRange === 'function') {
      try { next.setSelectionRange(caret, caret); } catch (error) { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------------
  // SVG 图表：折线 / 柱状 / 环形，仅水平虚线网格
  // ------------------------------------------------------------------------
  const axisNum = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return '--';
    if (Math.abs(n) >= 10000) return `${(n / 1000).toFixed(0)}k`;
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  };

  const svgText = (x, y, text, extra = '') => (
    `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#9ca3af" ${extra}>${esc(text)}</text>`
  );

  function drawLineChart(el, options) {
    const labels = options.labels || [];
    const series = (options.series || []).filter((s) => Array.isArray(s.values) && s.values.length);
    if (!labels.length || !series.length) {
      el.innerHTML = '<div class="chart-empty">暂无数据</div>';
      return;
    }
    const width = Math.max(280, el.clientWidth || 560);
    const height = el.clientHeight || 280;
    const pad = { t: 16, r: 14, b: 26, l: 42 };
    const plotW = width - pad.l - pad.r;
    const plotH = height - pad.t - pad.b;
    const values = series.flatMap((s) => s.values.map(Number)).filter(Number.isFinite);
    let lo = options.min != null ? options.min : Math.min(...values);
    let hi = options.max != null ? options.max : Math.max(...values);
    if (options.baselineZero) lo = Math.min(0, lo);
    if (hi === lo) hi = lo + 1;
    const span = hi - lo;
    const yOf = (v) => pad.t + plotH * (1 - (v - lo) / span);
    const xOf = (i) => pad.l + (labels.length === 1 ? plotW / 2 : (plotW * i) / (labels.length - 1));

    let grid = '';
    for (let i = 0; i <= 4; i += 1) {
      const value = lo + (span * i) / 4;
      const y = yOf(value);
      grid += `<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${(width - pad.r).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#f3f4f6" stroke-width="1" stroke-dasharray="4 4"/>`;
      grid += svgText(pad.l - 8, y + 3.5, `${axisNum(value)}${options.unit || ''}`, 'text-anchor="end"');
    }

    const step = labels.length <= 12 ? 1 : Math.max(1, Math.ceil(labels.length / 6));
    let xText = '';
    labels.forEach((label, i) => {
      if (i % step !== 0 && i !== labels.length - 1) return;
      xText += svgText(xOf(i), height - 8, label, 'text-anchor="middle"');
    });

    let marks = '';
    series.forEach((s, si) => {
      const points = s.values.map((v, i) => `${xOf(i).toFixed(1)},${yOf(Number(v)).toFixed(1)}`);
      const baseline = (pad.t + plotH).toFixed(1);
      if (si === 0) {
        const gid = `chartGrad${chartSeq += 1}`;
        marks += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${s.color}" stop-opacity="0.2"/><stop offset="100%" stop-color="${s.color}" stop-opacity="0"/></linearGradient></defs>`;
        marks += `<path d="M${xOf(0).toFixed(1)},${baseline} L${points.join(' L')} L${xOf(labels.length - 1).toFixed(1)},${baseline} Z" fill="url(#${gid})" stroke="none"/>`;
      }
      marks += `<polyline points="${points.join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      s.values.forEach((v, i) => {
        marks += `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(Number(v)).toFixed(1)}" r="${i === labels.length - 1 ? 3.2 : 2}" fill="#ffffff" stroke="${s.color}" stroke-width="1.6"><title>${esc(labels[i])} · ${esc(s.name)} ${axisNum(v)}${esc(options.unit || '')}</title></circle>`;
      });
    });

    el.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" role="img" aria-label="${esc(series.map((s) => s.name).join('、'))}趋势">${grid}${xText}${marks}</svg>`;
  }

  function drawBarChart(el, options) {
    const labels = options.labels || [];
    const values = (options.values || []).map(Number);
    if (!labels.length || !values.length) {
      el.innerHTML = '<div class="chart-empty">暂无数据</div>';
      return;
    }
    const width = Math.max(280, el.clientWidth || 560);
    const height = el.clientHeight || 280;
    const pad = { t: 18, r: 14, b: 26, l: 42 };
    const plotW = width - pad.l - pad.r;
    const plotH = height - pad.t - pad.b;
    let hi = options.max != null ? options.max : Math.max(...values, 1);
    if (hi === 0) hi = 1;
    const yOf = (v) => pad.t + plotH * (1 - v / hi);

    let grid = '';
    for (let i = 0; i <= 4; i += 1) {
      const value = (hi * i) / 4;
      const y = yOf(value);
      grid += `<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${(width - pad.r).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#f3f4f6" stroke-width="1" stroke-dasharray="4 4"/>`;
      grid += svgText(pad.l - 8, y + 3.5, `${axisNum(value)}${options.unit || ''}`, 'text-anchor="end"');
    }

    const slot = plotW / labels.length;
    const barW = Math.min(26, slot * 0.58);
    const step = Math.max(1, Math.ceil(labels.length / 8));
    let bars = '';
    values.forEach((value, i) => {
      const x = pad.l + slot * i + (slot - barW) / 2;
      const y = yOf(Math.max(0, value));
      const h = Math.max(2, pad.t + plotH - y);
      const color = options.color || INDIGO;
      bars += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${color}" opacity="${options.highlight === i ? 1 : 0.82}"><title>${esc(labels[i])} ${axisNum(value)}${esc(options.unit || '')}</title></rect>`;
      if (labels.length <= 8) {
        bars += svgText(x + barW / 2, y - 6, axisNum(value), 'text-anchor="middle"');
      }
      if (i % step === 0 || i === labels.length - 1) {
        bars += svgText(x + barW / 2, height - 8, labels[i], 'text-anchor="middle"');
      }
    });

    el.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" role="img" aria-label="${esc(options.name || '柱状图')}">${grid}${bars}</svg>`;
  }

  function donutArc(cx, cy, outer, inner, from, to) {
    const point = (r, angle) => [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
    const [x0, y0] = point(outer, from);
    const [x1, y1] = point(outer, to);
    const [x2, y2] = point(inner, to);
    const [x3, y3] = point(inner, from);
    const large = to - from > Math.PI ? 1 : 0;
    return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${outer} ${outer} 0 ${large} 1 ${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)} A${inner} ${inner} 0 ${large} 0 ${x3.toFixed(1)} ${y3.toFixed(1)} Z`;
  }

  function drawDonut(el, options) {
    const segments = (options.segments || []).filter((s) => Number(s.value) > 0);
    const total = segments.reduce((sum, s) => sum + Number(s.value), 0);
    if (!total) {
      el.innerHTML = '<div class="chart-empty">暂无数据</div>';
      return;
    }
    const width = Math.max(240, el.clientWidth || 320);
    const height = el.clientHeight || 280;
    const cx = width / 2;
    const cy = height / 2;
    const outer = Math.max(40, Math.min(width, height) / 2 - 12);
    const inner = outer * 0.66;
    let angle = -Math.PI / 2;
    let paths = '';

    if (segments.length === 1) {
      const mid = (outer + inner) / 2;
      paths = `<circle cx="${cx}" cy="${cy}" r="${mid}" fill="none" stroke="${segments[0].color || INDIGO}" stroke-width="${outer - inner}"/>`;
    } else {
      segments.forEach((segment, index) => {
        const sweep = (Number(segment.value) / total) * Math.PI * 2;
        const gap = 0.018;
        const from = angle + gap;
        const to = angle + sweep - gap;
        paths += `<path d="${donutArc(cx, cy, outer, inner, from, Math.max(from + 0.01, to))}" fill="${segment.color || INDIGO_SHADES[index % INDIGO_SHADES.length]}"><title>${esc(segment.name)} ${num(segment.value)} (${pct(segment.value, total)}%)</title></path>`;
        angle += sweep;
      });
    }

    el.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" role="img" aria-label="${esc(options.name || '环形图')}">
      ${paths}
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="28" font-weight="700" fill="#111827">${esc(options.centerValue != null ? options.centerValue : total)}</text>
      <text x="${cx}" y="${cy + 18}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11" fill="#9ca3af">${esc(options.centerLabel || '')}</text>
    </svg>`;
  }

  function chart(id, draw) {
    const el = document.getElementById(id);
    if (el) draw(el);
  }

  // ------------------------------------------------------------------------
  // 表格 / 分页 / 空状态
  // ------------------------------------------------------------------------
  const emptyRow = (colspan, text = '暂无符合条件的数据') => `<tr><td colspan="${colspan}"><div class="table-empty">${esc(text)}</div></td></tr>`;

  const loadingState = (text = '正在连接后端数据…') => `
    <div class="card card-pad skeleton-card">
      <div class="loading-bar"></div>
      <p class="hint">${esc(text)}</p>
    </div>`;

  const pageInfo = (total, page, size) => {
    const pages = Math.max(1, Math.ceil(total / size));
    const current = Math.min(Math.max(1, page), pages);
    return { pages, current, start: (current - 1) * size };
  };

  function pagerHtml(total, page, size, action) {
    const info = pageInfo(total, page, size);
    return `
      <div class="pager">
        <button class="btn btn-ghost btn-sm" type="button" data-action="${action}" data-page="${info.current - 1}" ${info.current <= 1 ? 'disabled' : ''}>上一页</button>
        <span class="mono">第 ${info.current} / ${info.pages} 页</span>
        <button class="btn btn-ghost btn-sm" type="button" data-action="${action}" data-page="${info.current + 1}" ${info.current >= info.pages ? 'disabled' : ''}>下一页</button>
      </div>`;
  }

  function tableFoot(total, page, size, action) {
    const info = pageInfo(total, page, size);
    const from = total ? info.start + 1 : 0;
    const to = Math.min(total, info.start + size);
    return `
      <div class="table-foot">
        <span>共 ${nf.format(total)} 条 · 当前 ${from}-${to}</span>
        ${pagerHtml(total, page, size, action)}
      </div>`;
  }

  // ------------------------------------------------------------------------
  // 路由与渲染入口
  // ------------------------------------------------------------------------
  const ROUTE_META = {
    dashboard: { title: '运营仪表盘', subtitle: '社区关键指标与实时告警总览', view: renderDashboard },
    alerts: { title: '实时告警', subtitle: '告警派单、处置与闭环跟踪', view: renderAlerts },
    rooms: { title: '楼栋房间', subtitle: '楼栋、房间、住客与实时环境', view: renderRooms },
    devices: { title: '设备状态', subtitle: '设备在线率与离线点位', view: renderDevices },
    health: { title: '健康档案', subtitle: '体征监测、慢病与用药依从', view: renderHealth },
    services: { title: '生活服务', subtitle: '餐饮、活动、保洁与探访', view: renderServices },
    analysis: { title: '运营分析', subtitle: '入住、收入、能耗与人员负荷', view: renderAnalysis },
    risk: { title: '风险热力', subtitle: '按空间聚合的历史事件风险分布', view: renderRisk },
    settings: { title: '系统设置', subtitle: '数据源、刷新频率与处置人', view: renderSettings },
  };

  const CHART_DRAWERS = {};

  function parseRoute() {
    const key = (location.hash || '').replace(/^#\/?/, '').split(/[?/]/)[0];
    return ROUTE_META[key] ? key : 'dashboard';
  }

  function render() {
    const meta = ROUTE_META[route] || ROUTE_META.dashboard;
    const title = document.getElementById('pageTitle');
    const subtitle = document.getElementById('pageSubtitle');
    if (title) title.textContent = meta.title;
    if (subtitle) subtitle.textContent = meta.subtitle;
    document.querySelectorAll('.rail-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.view === route);
    });
    const view = document.getElementById('view');
    if (view) view.innerHTML = meta.view();
    drawRouteCharts();
    updateChrome();
  }

  function drawRouteCharts() {
    const drawer = CHART_DRAWERS[route];
    if (drawer) drawer();
  }

  // ------------------------------------------------------------------------
  // KPI
  // ------------------------------------------------------------------------
  function kpiCard({ label, value, unit = '', chipText = '', tone = 'neutral', foot = '' }) {
    return `
      <article class="kpi">
        <div class="kpi-top">
          <span class="kpi-label">${esc(label)}</span>
          ${chipText ? chip(chipText, tone) : ''}
        </div>
        <div class="kpi-value">${esc(value)}${unit ? `<span class="kpi-unit">${esc(unit)}</span>` : ''}</div>
        <div class="kpi-foot">${esc(foot)}</div>
      </article>`;
  }

  // ------------------------------------------------------------------------
  // 告警表格
  // ------------------------------------------------------------------------
  function alertAction(alert) {
    const flow = STATUS_FLOW[alert.status];
    if (!flow) return '<span class="muted">已归档</span>';
    return `<button class="btn btn-ghost btn-sm" type="button" data-action="alert-next" data-id="${esc(alert.id)}">${esc(flow.label)}</button>`;
  }

  function alertRows(rows) {
    if (!rows.length) return emptyRow(8, '当前筛选条件下没有告警');
    return rows.map((alert) => `
      <tr>
        <td class="mono muted">${esc(alert.time || '--:--')}</td>
        <td class="mono">${esc(alert.id)}</td>
        <td class="strong">${esc(alert.type)}</td>
        <td><button class="link-btn" type="button" data-action="alert-room" data-room="${esc(alert.roomId)}">${esc(alert.roomNumber || alert.roomId)}</button></td>
        <td>${levelChip(alert.level)}</td>
        <td>${statusChip(alert.status)}</td>
        <td>${alert.handler ? esc(alert.handler) : '<span class="muted">未分配</span>'}</td>
        <td class="actions"><span class="row-actions">${alertAction(alert)}<button class="btn btn-ghost btn-sm" type="button" data-action="alert-timeline" data-id="${esc(alert.id)}">时间线</button></span></td>
      </tr>`).join('');
  }

  function alertsTable(rows) {
    return `
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>时间</th><th>告警编号</th><th>告警类型</th><th>房间</th>
              <th>级别</th><th>状态</th><th>处理人</th><th class="actions">操作</th>
            </tr>
          </thead>
          <tbody>${alertRows(rows)}</tbody>
        </table>
      </div>`;
  }

  // ------------------------------------------------------------------------
  // 仪表盘
  // ------------------------------------------------------------------------
  function renderDashboard() {
    if (!store.kpi) return loadingState();
    const kpi = store.kpi;
    const alerts = store.alerts || [];
    const pendingAlerts = alerts.filter((alert) => alert.status === '待处置').length;
    const occupancy = Array.isArray(store.modules.analysis?.occupancyTrend) ? store.modules.analysis.occupancyTrend : [];
    const safetyTrend = Array.isArray(store.modules.safety?.trend) ? store.modules.safety.trend : [];
    const buildingRows = (store.buildings || []).filter((b) => b.capacity > 0);
    const care = Object.entries(kpi.careLoad || {}).map(([name, value], index) => ({
      name,
      value: Number(value) || 0,
      color: INDIGO_SHADES[index % INDIGO_SHADES.length],
    }));
    const careTotal = care.reduce((sum, item) => sum + item.value, 0);

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '在住长者', value: num(kpi.residents), unit: '人', chipText: '+0.9%', tone: 'pos', foot: `平均年龄 ${num(kpi.avgAge)} 岁 · 在册 ${num(kpi.residents)} 人` })}
        ${kpiCard({ label: '床位入住率', value: num(kpi.occupancy), unit: '%', chipText: '+2pt', tone: 'pos', foot: `占用 ${num(kpi.residents)} / ${num(kpi.beds)} 床 · 较上月` })}
        ${kpiCard({ label: '可自理老人', value: num(kpi.careCategory?.self?.residents), unit: '人', chipText: `${num(kpi.careCategory?.self?.occupancy)}%`, tone: 'pos', foot: `自理 / 半自理 · ${num(kpi.careCategory?.self?.beds)} 床 · 告警 ${num(kpi.careCategory?.self?.alerts)}` })}
        ${kpiCard({ label: '不可自理老人', value: num(kpi.careCategory?.dependent?.residents), unit: '人', chipText: `${num(kpi.careCategory?.dependent?.occupancy)}%`, tone: 'neg', foot: `全护理 / 认知照护 · ${num(kpi.careCategory?.dependent?.beds)} 床 · 告警 ${num(kpi.careCategory?.dependent?.alerts)}` })}
        ${kpiCard({ label: '开放告警', value: num(kpi.openAlerts), unit: '件', chipText: '-1 件', tone: 'pos', foot: `待处置 ${num(pendingAlerts)} 件 · 平均响应 ${num(store.modules.safety?.summary?.avgResponse || 0)} 分钟` })}
        ${kpiCard({ label: '当班护理', value: num(kpi.staffOnDuty), unit: '人', chipText: '持平', tone: 'neutral', foot: `人均照护 ${num(store.modules.analysis?.summary?.residentsPerStaff || 0, 1)} 位长者` })}
      </div>

      <div class="chart-grid">
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>入住率趋势</h2>
              <p class="chart-note">近 12 个月 · 月末值</p>
            </div>
            <span class="chip pos">+2pt 环比</span>
          </div>
          <div class="chart-body" id="chartOccupancy"></div>
        </section>
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>护理等级分布</h2>
              <p class="chart-note">在住长者 ${num(careTotal)} 人</p>
            </div>
          </div>
          <div class="chart-body" id="chartCare"></div>
          <div class="legend">
            ${care.filter((item) => item.value > 0).map((item) => `<span class="legend-item"><span class="legend-swatch" style="background:${item.color}"></span>${esc(item.name)} ${num(item.value)}</span>`).join('')}
          </div>
        </section>
      </div>

      <div class="chart-grid">
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>今日告警时段分布</h2>
              <p class="chart-note">按小时统计 · 件</p>
            </div>
            <span class="chip ${(store.modules.safety?.summary?.open || 0) > 0 ? 'neg' : 'pos'}">开放 ${num(store.modules.safety?.summary?.open || 0)} 件</span>
          </div>
          <div class="chart-body" id="chartAlertHours"></div>
        </section>
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>楼栋入住率</h2>
              <p class="chart-note">仅统计居住类楼栋</p>
            </div>
            <a class="card-link" href="#/rooms">房间明细</a>
          </div>
          ${barList(buildingRows.map((b) => ({ label: b.name.replace('颐养公寓 ', '').replace('认知症照护单元', '认知照护'), percent: b.occupancy, value: `${b.occupancy}%` })))}
          <p class="chart-note">总床位 ${num(buildingRows.reduce((sum, b) => sum + b.capacity, 0))} · 在住 ${num(buildingRows.reduce((sum, b) => sum + b.residents, 0))}</p>
        </section>
      </div>

      <section class="card table-card">
        <div class="card-head">
          <div>
            <h2>最新告警</h2>
            <p>状态链：待处置 → 已派单 → 处理中 → 待复核 → 已闭环</p>
          </div>
          <a class="card-link" href="#/alerts">查看全部 ${alerts.length} 条</a>
        </div>
        ${alertsTable(alerts.slice(0, 5))}
      </section>`;
  }

  function drawDashboardCharts() {
    const analysis = store.modules.analysis;
    const safety = store.modules.safety;
    const kpi = store.kpi;
    chart('chartOccupancy', (el) => {
      const trend = analysis?.occupancyTrend || [];
      drawLineChart(el, {
        labels: trend.map((item) => item.month),
        series: [{ name: '入住率', values: trend.map((item) => item.rate), color: INDIGO }],
        min: 50,
        max: 90,
        unit: '%',
      });
    });
    chart('chartCare', (el) => {
      const care = Object.entries(kpi?.careLoad || {}).map(([name, value], index) => ({
        name, value: Number(value) || 0, color: INDIGO_SHADES[index % INDIGO_SHADES.length],
      }));
      drawDonut(el, { segments: care, centerValue: num(kpi?.residents || 0), centerLabel: '在住长者', name: '护理等级分布' });
    });
    chart('chartAlertHours', (el) => {
      const trend = safety?.trend || [];
      drawBarChart(el, {
        labels: trend.map((item) => `${item.hour}时`),
        values: trend.map((item) => item.count),
        max: 4,
        name: '告警时段分布',
        unit: '',
      });
    });
  }

  CHART_DRAWERS.dashboard = drawDashboardCharts;

  // ------------------------------------------------------------------------
  // 实时告警
  // ------------------------------------------------------------------------
  function renderAlerts() {
    if (!store.kpi || !store.alerts) return loadingState();
    const safety = store.modules.safety;
    const summary = safety?.summary || {};
    const statuses = ['全部', '待处置', '已派单', '处理中', '待复核', '已闭环'];
    const current = store.filters.alertStatus;
    const rows = store.alerts.filter((alert) => current === '全部' || alert.status === current);
    const counts = store.alerts.reduce((acc, alert) => {
      acc[alert.status] = (acc[alert.status] || 0) + 1;
      return acc;
    }, {});

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '开放告警', value: num(summary.open ?? store.kpi.openAlerts), unit: '件', chipText: '实时', tone: 'indigo', foot: `待处置 ${num(counts['待处置'] || 0)} 件 · 紧急 ${num(summary.urgent || 0)} 件` })}
        ${kpiCard({ label: '今日已闭环', value: num(summary.closedToday || 0), unit: '件', chipText: '+1 件', tone: 'pos', foot: '闭环率按今日告警统计' })}
        ${kpiCard({ label: '平均响应时长', value: num(summary.avgResponse || 0), unit: '分钟', chipText: '-12%', tone: 'pos', foot: '从触发到首次接单' })}
        ${kpiCard({ label: '设备在线率', value: num(summary.onlineRate || 0, 1), unit: '%', chipText: '正常', tone: 'pos', foot: `接入设备 ${num(summary.devices || 0)} 台` })}
      </div>

      <section class="card table-card">
        <div class="card-head">
          <div>
            <h2>告警工单</h2>
            <p>共 ${num(store.alerts.length)} 条 · 处理人统一记录为「${esc(store.settings.handler)}」</p>
          </div>
          <span class="chip neutral">自动刷新 ${num(store.settings.coreInterval)}s</span>
        </div>
        <div class="filter-bar">
          ${statuses.map((status) => {
            const count = status === '全部' ? store.alerts.length : (counts[status] || 0);
            return `<button class="filter-chip ${current === status ? 'active' : ''}" type="button" data-filter="alertStatus" data-value="${esc(status)}">${esc(status)} <span class="mono">${count}</span></button>`;
          }).join('')}
          <span class="spacer"></span>
          <span class="hint">点击右侧按钮推进状态，闭环后不可回退</span>
        </div>
        ${alertsTable(rows)}
        <div class="table-foot">
          <span>当前显示 ${num(rows.length)} 条</span>
          <span class="mono">最后同步 ${esc(store.lastSync || '--:--:--')}</span>
        </div>
      </section>`;
  }

  // ------------------------------------------------------------------------
  // 楼栋房间
  // ------------------------------------------------------------------------
  const shortBuilding = (name) => String(name || '')
    .replace('自理颐养公寓 ', '自理')
    .replace('医疗护理中心', '护理中心')
    .replace('综合服务中心', '服务中心')
    .replace('康复活动中心', '活动中心')
    .replace('认知症照护单元', '认知照护')
    .replace('全护理中心', '全护理');

  function renderRooms() {
    if (!store.rooms || !store.kpi) return loadingState('正在加载 302 个房间…');
    const rooms = store.rooms;
    const filters = store.filters;
    const buildings = store.buildings || [];
    const categoryBuildings = filters.roomsCategory === 'all'
      ? buildings
      : buildings.filter((b) => b.careCategory === filters.roomsCategory);
    const allFloors = [...new Set(rooms.map((room) => room.floor))].sort((a, b) => a - b);
    const query = filters.roomsQuery.trim().toLowerCase();
    const filtered = rooms.filter((room) => {
      if (filters.roomsCategory !== 'all' && room.careCategory !== filters.roomsCategory) return false;
      if (filters.roomsBuilding !== '全部' && room.buildingId !== filters.roomsBuilding) return false;
      if (filters.roomsFloor !== '全部' && String(room.floor) !== String(filters.roomsFloor)) return false;
      if (!query) return true;
      const haystack = [room.number, room.buildingName, room.type, ...(room.residents || []).map((r) => r.name)].join(' ').toLowerCase();
      return haystack.includes(query);
    });
    const info = pageInfo(filtered.length, filters.roomsPage, 20);
    const pageRooms = filtered.slice(info.start, info.start + 20);

    const residentRooms = rooms.filter((room) => room.kind === 'resident');
    const capacity = residentRooms.reduce((sum, room) => sum + Number(room.capacity || room.beds || 0), 0);
    const occupied = rooms.reduce((sum, room) => sum + (room.residents || []).length, 0);
    const vacant = residentRooms.filter((room) => (room.residents || []).length === 0).length;
    const publicCount = rooms.length - residentRooms.length;
    const temps = rooms.map((room) => Number(room.telemetry?.temp)).filter(Number.isFinite);

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '房间总数', value: num(rooms.length), unit: '间', chipText: `${num(buildings.length)} 栋`, tone: 'indigo', foot: `含 ${num(publicCount)} 间公共配套` })}
        ${kpiCard({ label: '在住长者', value: num(occupied), unit: '人', chipText: `${pct(occupied, capacity)}%`, tone: 'pos', foot: `床位占用 ${num(occupied)} / ${num(capacity)}` })}
        ${kpiCard({ label: '空置房间', value: num(vacant), unit: '间', chipText: `${pct(vacant, residentRooms.length)}%`, tone: 'neutral', foot: `可用床位 ${num(Math.max(0, capacity - occupied))} 张` })}
        ${kpiCard({ label: '平均室温', value: temps.length ? (temps.reduce((a, b) => a + b, 0) / temps.length).toFixed(1) : '--', unit: '°C', chipText: '舒适', tone: 'pos', foot: '来自房间温湿度计' })}
      </div>

      <section class="card table-card">
        <div class="card-head">
          <div>
            <h2>房间明细</h2>
            <p>房间数据按需加载 · 点击房间查看住客、设备与呼叫记录</p>
          </div>
          <button class="btn btn-ghost btn-sm" type="button" data-action="rooms-refresh">刷新房间</button>
        </div>
        <div class="filter-bar">
          ${[
            { id: 'all', label: '全部分区' },
            { id: 'self', label: '可自理' },
            { id: 'dependent', label: '不可自理' },
            { id: 'public', label: '公共服务' },
          ].map((opt) => `<button class="filter-chip ${filters.roomsCategory === opt.id ? 'active' : ''}" type="button" data-filter="roomsCategory" data-value="${opt.id}">${opt.label} <span class="mono">${opt.id === 'all' ? rooms.length : rooms.filter((r) => r.careCategory === opt.id).length}</span></button>`).join('')}
          <span class="filter-divider"></span>
          <button class="filter-chip ${filters.roomsBuilding === '全部' ? 'active' : ''}" type="button" data-filter="roomsBuilding" data-value="全部">全部楼栋 <span class="mono">${rooms.length}</span></button>
          ${categoryBuildings.map((building) => {
            const count = rooms.filter((room) => room.buildingId === building.id).length;
            return `<button class="filter-chip ${filters.roomsBuilding === building.id ? 'active' : ''}" type="button" data-filter="roomsBuilding" data-value="${esc(building.id)}">${esc(shortBuilding(building.name))} <span class="mono">${count}</span></button>`;
          }).join('')}
          <select class="select" id="roomsFloor" aria-label="楼层筛选">
            <option value="全部" ${filters.roomsFloor === '全部' ? 'selected' : ''}>全部楼层</option>
            ${allFloors.map((floor) => `<option value="${floor}" ${String(filters.roomsFloor) === String(floor) ? 'selected' : ''}>${floor}F</option>`).join('')}
          </select>
          <input class="input input-search" id="roomsSearch" data-focus="rooms-search" type="search" placeholder="搜索房间号或住客" value="${esc(filters.roomsQuery)}" aria-label="搜索房间" />
          <span class="spacer"></span>
          <span class="hint">共 ${num(filtered.length)} 间</span>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>房间</th><th>楼栋</th><th>分区</th><th>楼层</th><th>户型</th><th>住客</th>
                <th class="num">床位</th><th class="num">温度</th><th class="num">CO₂</th><th>状态</th><th class="actions">操作</th>
              </tr>
            </thead>
            <tbody>
              ${pageRooms.length ? pageRooms.map((room) => {
                const residents = room.residents || [];
                const occupancy = residents.length >= Number(room.capacity || room.beds || 0) ? '满员' : residents.length === 0 ? '空置' : '部分入住';
                const tone = occupancy === '满员' ? 'pos' : occupancy === '空置' ? 'neutral' : 'indigo';
                const co2 = Number(room.telemetry?.co2);
                return `
                  <tr>
                    <td class="mono strong">${esc(room.number)}</td>
                    <td>${esc(shortBuilding(room.buildingName))}</td>
                    <td>${categoryChip(room.careCategory)}</td>
                    <td class="mono">${num(room.floor)}F</td>
                    <td>${esc(room.type)}</td>
                    <td title="${esc(residents.map((r) => r.name).join('、') || '空置')}">${residents.length ? esc(residents.map((r) => r.name).join('、')) : '<span class="muted">—</span>'}</td>
                    <td class="num">${residents.length} / ${num(room.capacity || room.beds)}</td>
                    <td class="num">${Number.isFinite(Number(room.telemetry?.temp)) ? `${Number(room.telemetry.temp).toFixed(1)}°C` : '--'}</td>
                    <td class="num ${co2 > 800 ? 'text-neg' : ''}">${Number.isFinite(co2) ? `${num(co2)} ppm` : '--'}</td>
                    <td>${chip(occupancy, tone)}</td>
                    <td class="actions"><button class="btn btn-ghost btn-sm" type="button" data-action="room-open" data-room="${esc(room.id)}">详情</button></td>
                  </tr>`;
              }).join('') : emptyRow(11, '没有匹配的房间')}
            </tbody>
          </table>
        </div>
        ${tableFoot(filtered.length, info.current, 20, 'rooms-page')}
      </section>`;
  }

  // ------------------------------------------------------------------------
  // 设备状态
  // ------------------------------------------------------------------------
  function renderDevices() {
    const safety = store.modules.safety;
    if (!safety) return loadingState('正在加载设备运行数据…');
    const devices = safety.devices || [];
    const summary = safety.summary || {};
    const total = devices.reduce((sum, device) => sum + Number(device.total || 0), 0);
    const online = devices.reduce((sum, device) => sum + Number(device.online || 0), 0);
    const offline = Math.max(0, total - online);
    const offlineDevices = devices
      .map((device) => ({ ...device, offline: Math.max(0, Number(device.total) - Number(device.online)), rate: rateOf(Number(device.online), Number(device.total)) }))
      .filter((device) => device.offline > 0)
      .sort((a, b) => b.offline - a.offline);
    const current = store.filters.deviceStatus;
    const rows = devices.map((device) => ({
      ...device,
      offline: Math.max(0, Number(device.total) - Number(device.online)),
      rate: rateOf(Number(device.online), Number(device.total)),
    })).filter((device) => current === '全部' || device.status === current);
    const lowest = [...devices].map((device) => ({
      ...device,
      rate: rateOf(Number(device.online), Number(device.total)),
    })).sort((a, b) => a.rate - b.rate).slice(0, 7);

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '设备类型', value: num(devices.length), unit: '类', chipText: '已接入', tone: 'indigo', foot: `覆盖 ${num(total)} 个点位` })}
        ${kpiCard({ label: '接入设备', value: num(total), unit: '台', chipText: '+12', tone: 'pos', foot: `在线 ${num(online)} 台` })}
        ${kpiCard({ label: '在线率', value: num(summary.onlineRate || pct(online, total), 1), unit: '%', chipText: '+0.3pt', tone: 'pos', foot: `离线 ${num(offline)} 台` })}
        ${kpiCard({ label: '离线设备', value: num(offline), unit: '台', chipText: offline > 0 ? '待巡检' : '正常', tone: offline > 0 ? 'neg' : 'pos', foot: `${offlineDevices.length} 类设备存在离线点位` })}
      </div>

      <div class="chart-grid equal align-start">
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>在线率最低设备</h2>
              <p class="chart-note">按在线率升序 · 取前 7 类</p>
            </div>
            <a class="card-link" href="#/alerts">告警工单</a>
          </div>
          ${barList(lowest.map((device) => ({ label: device.name, percent: device.rate, value: `${device.rate}%` })))}
        </section>
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>离线点位清单</h2>
              <p class="chart-note">共 ${offlineDevices.length} 类设备需要巡检</p>
            </div>
            <span class="chip ${offline ? 'neg' : 'pos'}">${num(offline)} 台</span>
          </div>
          <div class="list">
            ${offlineDevices.length ? offlineDevices.map((device) => `
              <div class="list-item">
                <div class="list-main">
                  <strong>${esc(device.name)}</strong>
                  <span>覆盖 ${num(device.total)} 个点位 · 在线 ${num(device.online)}</span>
                </div>
                <div class="list-side">
                  <strong>${num(device.offline)} 台</strong>
                  <span>${statusChip(device.status)}</span>
                </div>
              </div>`).join('') : '<div class="table-empty">所有设备点位在线</div>'}
          </div>
        </section>
      </div>

      <section class="card table-card">
        <div class="card-head">
          <div>
            <h2>设备在线明细</h2>
            <p>在线率 = 在线点位 / 覆盖点位</p>
          </div>
          <span class="chip neutral">自动刷新 ${num(store.settings.moduleInterval)}s</span>
        </div>
        <div class="filter-bar">
          ${['全部', '正常', '部分离线'].map((status) => {
            const count = status === '全部' ? devices.length : devices.filter((device) => device.status === status).length;
            return `<button class="filter-chip ${current === status ? 'active' : ''}" type="button" data-filter="deviceStatus" data-value="${esc(status)}">${esc(status)} <span class="mono">${count}</span></button>`;
          }).join('')}
          <span class="spacer"></span>
          <span class="hint">${esc(safety.updatedAt ? `数据更新于 ${safety.updatedAt}` : '')}</span>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>设备类型</th><th class="num">覆盖点位</th><th class="num">在线</th><th class="num">离线</th><th>在线率</th><th>状态</th></tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((device) => `
                <tr>
                  <td class="strong">${esc(device.name)}</td>
                  <td class="num">${num(device.total)}</td>
                  <td class="num">${num(device.online)}</td>
                  <td class="num ${device.offline ? 'text-neg' : ''}">${num(device.offline)}</td>
                  <td>${progressCell(device.rate)}</td>
                  <td>${statusChip(device.status)}</td>
                </tr>`).join('') : emptyRow(6, '没有匹配的设备')}
            </tbody>
          </table>
        </div>
        <div class="table-foot">
          <span>共 ${num(devices.length)} 类设备 · ${num(total)} 个点位</span>
          <span class="mono">在线率 ${num(rateOf(online, total), 1)}%</span>
        </div>
      </section>`;
  }

  // ------------------------------------------------------------------------
  // 健康档案
  // ------------------------------------------------------------------------
  function renderHealth() {
    const health = store.modules.health;
    if (!health) return loadingState('正在加载健康监测数据…');
    const summary = health.summary || {};
    const trend = health.trend || [];
    const conditions = (health.conditions || []).slice().sort((a, b) => b.count - a.count);
    const meds = health.meds || [];
    const vitals = health.vitals || [];
    const riskRank = { high: 0, medium: 1, low: 2 };
    const sorted = vitals.slice().sort((a, b) => (riskRank[a.risk] ?? 3) - (riskRank[b.risk] ?? 3) || (b.abnormal ? 1 : 0) - (a.abnormal ? 1 : 0));
    const filter = store.filters.healthRisk;
    const filtered = sorted.filter((v) => {
      if (filter === '高风险') return v.risk === 'high';
      if (filter === '需关注') return v.risk === 'medium';
      if (filter === '异常指标') return v.abnormal;
      return true;
    });
    const info = pageInfo(filtered.length, store.filters.healthPage, 15);
    const rows = filtered.slice(info.start, info.start + 15);
    const maxCondition = Math.max(1, ...conditions.map((item) => item.count));

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '监测长者', value: num(summary.monitored), unit: '人', chipText: '全覆盖', tone: 'pos', foot: `平均年龄 ${num(store.kpi?.avgAge || 0)} 岁` })}
        ${kpiCard({ label: '异常体征', value: num(summary.abnormal), unit: '人', chipText: summary.abnormal > 3 ? '+1' : '-2', tone: summary.abnormal > 3 ? 'neg' : 'pos', foot: '心率 / 血氧 / 血压触发' })}
        ${kpiCard({ label: '平均心率', value: num(summary.avgHr), unit: 'bpm', chipText: '平稳', tone: 'pos', foot: `平均血氧 ${num(summary.avgSpo2, 1)}%` })}
        ${kpiCard({ label: '用药依从率', value: num(summary.adherence), unit: '%', chipText: '+3pt', tone: 'pos', foot: `平均睡眠 ${num(summary.avgSleep, 1)} 小时` })}
      </div>

      <div class="chart-grid">
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>体征趋势</h2>
              <p class="chart-note">近 7 日平均心率与血氧</p>
            </div>
            <div class="legend" style="margin:0">
              <span class="legend-item"><span class="legend-swatch" style="background:${INDIGO}"></span>心率</span>
              <span class="legend-item"><span class="legend-swatch" style="background:#a5b4fc"></span>血氧</span>
            </div>
          </div>
          <div class="chart-body" id="chartHealthTrend"></div>
        </section>
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>睡眠时长</h2>
              <p class="chart-note">近 7 日平均 · 小时</p>
            </div>
            <span class="chip ${summary.avgSleep < 7 ? 'neg' : 'pos'}">${num(summary.avgSleep, 1)} h</span>
          </div>
          <div class="chart-body" id="chartHealthSleep"></div>
        </section>
      </div>

      <div class="chart-grid">
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>慢病分布</h2>
              <p class="chart-note">按患病人数排序 · 人</p>
            </div>
            <span class="chip neutral">${conditions.length} 类</span>
          </div>
          ${barList(conditions.map((item) => ({ label: item.name, percent: pct(item.count, maxCondition), value: num(item.count), soft: true })))}
        </section>
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>今日用药执行</h2>
              <p class="chart-note">已服用 / 应服用</p>
            </div>
            <span class="chip indigo">${num(meds.reduce((sum, item) => sum + item.done, 0))} 人次</span>
          </div>
          <div class="list">
            ${meds.map((med) => `
              <div class="list-item">
                <div class="list-main">
                  <strong>${esc(med.name)}</strong>
                  <span>${esc(med.time)} · ${num(med.done)} / ${num(med.total)} 人</span>
                </div>
                <div class="list-side" style="width:120px">
                  ${progressCell(pct(med.done, med.total))}
                </div>
              </div>`).join('')}
          </div>
          <p class="chart-note">依从率低于 80% 的长者会进入重点随访名单。</p>
        </section>
      </div>

      <section class="card table-card">
        <div class="card-head">
          <div>
            <h2>重点监护名单</h2>
            <p>按风险等级排序 · 共 ${num(vitals.length)} 位长者纳入监测</p>
          </div>
          <span class="chip neutral">更新于 ${esc(health.updatedAt || '--:--')}</span>
        </div>
        <div class="filter-bar">
          ${['全部', '高风险', '需关注', '异常指标'].map((name) => {
            const count = name === '全部' ? vitals.length : name === '异常指标' ? vitals.filter((v) => v.abnormal).length : vitals.filter((v) => v.risk === (name === '高风险' ? 'high' : 'medium')).length;
            return `<button class="filter-chip ${filter === name ? 'active' : ''}" type="button" data-filter="healthRisk" data-value="${esc(name)}">${esc(name)} <span class="mono">${count}</span></button>`;
          }).join('')}
          <span class="spacer"></span>
          <span class="hint">点击「档案」查看单人体征详情</span>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>长者</th><th>房间</th><th class="num">年龄</th><th>护理等级</th><th>分区</th><th class="num">心率</th><th class="num">血氧</th><th class="num">血压</th><th>风险</th><th class="actions">操作</th></tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((person) => `
                <tr>
                  <td class="strong">${esc(person.name)}<span class="muted"> · ${esc(person.gender)}</span></td>
                  <td class="mono">${esc(person.roomId)}</td>
                  <td class="num">${num(person.age)}</td>
                  <td>${careChip(person.care)}</td>
                  <td>${categoryChip(person.careCategory)}</td>
                  <td class="num ${person.hr > 100 || person.hr < 55 ? 'text-neg' : ''}">${num(person.hr)}</td>
                  <td class="num ${person.spo2 < 94 ? 'text-neg' : ''}">${num(person.spo2)}%</td>
                  <td class="num">${num(person.sbp)}/${num(person.dbp)}</td>
                  <td>${riskChip(person.risk)}</td>
                  <td class="actions"><button class="btn btn-ghost btn-sm" type="button" data-action="health-detail" data-id="${esc(person.id)}">档案</button></td>
                </tr>`).join('') : emptyRow(10, '没有匹配的长者')}
            </tbody>
          </table>
        </div>
        ${tableFoot(filtered.length, info.current, 15, 'health-page')}
      </section>`;
  }

  function drawHealthCharts() {
    const health = store.modules.health;
    const trend = health?.trend || [];
    chart('chartHealthTrend', (el) => drawLineChart(el, {
      labels: trend.map((item) => item.date),
      series: [
        { name: '心率', values: trend.map((item) => item.hr), color: INDIGO },
        { name: '血氧', values: trend.map((item) => item.spo2), color: '#a5b4fc' },
      ],
      min: 40,
      max: 100,
      unit: '',
    }));
    chart('chartHealthSleep', (el) => drawBarChart(el, {
      labels: trend.map((item) => item.date),
      values: trend.map((item) => item.sleep),
      max: 8,
      unit: 'h',
      name: '睡眠时长',
    }));
  }

  CHART_DRAWERS.health = drawHealthCharts;

  // ------------------------------------------------------------------------
  // 生活服务
  // ------------------------------------------------------------------------
  function renderServices() {
    const services = store.modules.services;
    if (!services) return loadingState('正在加载生活服务数据…');
    const summary = services.summary || {};
    const activities = services.activities || [];
    const cleaning = services.cleaning || [];
    const visits = services.visits || [];
    const menu = services.menu || [];
    const cleaningDone = cleaning.filter((item) => item.status === '已完成').length;

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '今日供餐', value: num(summary.meals), unit: '份', chipText: '+6 份', tone: 'pos', foot: `三餐覆盖 · 满意度 ${num(summary.satisfaction, 1)}%` })}
        ${kpiCard({ label: '活动场次', value: num(summary.activities), unit: '场', chipText: '满员 1 场', tone: 'indigo', foot: `报名 ${num(activities.reduce((sum, item) => sum + item.enrolled, 0))} 人次` })}
        ${kpiCard({ label: '保洁完成', value: `${num(cleaningDone)} / ${num(cleaning.length)}`, unit: '区', chipText: `${pct(cleaningDone, cleaning.length)}%`, tone: 'pos', foot: '按区域统计 · 进行中自动刷新' })}
        ${kpiCard({ label: '服务满意度', value: num(summary.satisfaction, 1), unit: '%', chipText: '+1.2pt', tone: 'pos', foot: `今日探访 ${num(summary.visits)} 组` })}
      </div>

      <div class="chart-grid equal">
        <section class="card table-card">
          <div class="card-head">
            <div>
              <h2>今日活动</h2>
              <p>报名进度与场地安排</p>
            </div>
            <span class="chip indigo">${num(activities.length)} 场</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>时间</th><th>活动</th><th>场地</th><th>报名</th></tr></thead>
              <tbody>
                ${activities.length ? activities.map((item) => `
                  <tr>
                    <td class="mono">${esc(item.time)}</td>
                    <td class="strong">${esc(item.name)}</td>
                    <td>${esc(item.place)}</td>
                    <td>${progressCell(pct(item.enrolled, item.capacity), `${item.enrolled}/${item.capacity}`)}</td>
                  </tr>`).join('') : emptyRow(4)}
              </tbody>
            </table>
          </div>
        </section>

        <section class="card table-card">
          <div class="card-head">
            <div>
              <h2>保洁进度</h2>
              <p>按区域跟踪 · 进行中自动刷新</p>
            </div>
            <span class="chip ${cleaningDone === cleaning.length ? 'pos' : 'indigo'}">${num(cleaningDone)} / ${num(cleaning.length)}</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>区域</th><th>负责人</th><th>进度</th><th>状态</th></tr></thead>
              <tbody>
                ${cleaning.length ? cleaning.map((item) => `
                  <tr>
                    <td class="strong">${esc(item.zone)}</td>
                    <td class="muted">${esc(item.staff)}</td>
                    <td>${progressCell(item.progress)}</td>
                    <td>${statusChip(item.status)}</td>
                  </tr>`).join('') : emptyRow(4)}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div class="chart-grid equal">
        <section class="card table-card">
          <div class="card-head">
            <div>
              <h2>探访登记</h2>
              <p>今日访客与在园状态</p>
            </div>
            <span class="chip pos">${num(visits.length)} 组</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>时间</th><th>访客</th><th>关系</th><th>房间</th><th>状态</th></tr></thead>
              <tbody>
                ${visits.length ? visits.map((item) => `
                  <tr>
                    <td class="mono">${esc(item.time)}</td>
                    <td class="strong">${esc(item.name)}</td>
                    <td>${esc(item.relation)}</td>
                    <td class="mono">${esc(item.roomId)}</td>
                    <td>${statusChip(item.status)}</td>
                  </tr>`).join('') : emptyRow(5)}
              </tbody>
            </table>
          </div>
        </section>

        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>今日餐食</h2>
              <p class="chart-note">按餐次统计 · 份</p>
            </div>
            <span class="chip indigo">${num(menu.reduce((sum, item) => sum + item.ordered, 0))} 份</span>
          </div>
          <div class="list">
            ${menu.map((meal) => `
              <div class="list-item">
                <div class="list-main">
                  <strong>${esc(meal.meal)} <span class="muted">· ${num(meal.calories)} kcal</span></strong>
                  <span>${esc(meal.dishes)}</span>
                </div>
                <div class="list-side">
                  <strong>${num(meal.ordered)} 份</strong>
                  <span>已预订</span>
                </div>
              </div>`).join('')}
          </div>
          <p class="chart-note">数据更新于 ${esc(services.updatedAt || '--:--')} · 软食与低糖餐按房间备注单独配送。</p>
        </section>
      </div>`;
  }

  // ------------------------------------------------------------------------
  // 运营分析
  // ------------------------------------------------------------------------
  function renderAnalysis() {
    const analysis = store.modules.analysis;
    if (!analysis) return loadingState('正在加载运营分析数据…');
    const summary = analysis.summary || {};
    const occupancyTrend = analysis.occupancyTrend || [];
    const buildings = store.buildings || analysis.buildings || [];
    const energy = analysis.energy || [];
    const staffLoad = analysis.staffLoad || [];
    const revenueSplit = (analysis.revenueSplit || []).map((item, index) => ({
      ...item,
      color: INDIGO_SHADES[index % INDIGO_SHADES.length],
    }));
    const lastEnergy = energy[energy.length - 1] || {};
    const revenueWan = (Number(summary.revenueMonth) || 0) / 10000;
    const costWan = (Number(summary.costMonth) || 0) / 10000;
    const profitWan = (Number(summary.profitMonth) || 0) / 10000;

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '本月收入', value: revenueWan.toFixed(1), unit: '万元', chipText: '+4.6%', tone: 'pos', foot: `折合 ${money(summary.revenueMonth)}` })}
        ${kpiCard({ label: '本月成本', value: costWan.toFixed(1), unit: '万元', chipText: '+2.1%', tone: 'neg', foot: `能耗 ${money(summary.energyMonth)} · 含人力` })}
        ${kpiCard({ label: '本月利润', value: profitWan.toFixed(1), unit: '万元', chipText: '+6.7%', tone: 'pos', foot: `利润率 ${num(pct(profitWan, revenueWan), 1)}%` })}
        ${kpiCard({ label: '整体入住率', value: num(summary.occupancy), unit: '%', chipText: '+2pt', tone: 'pos', foot: `人均照护 ${num(summary.residentsPerStaff, 1)} 位长者` })}
      </div>

      <div class="chart-grid">
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>入住率趋势</h2>
              <p class="chart-note">近 12 个月 · %</p>
            </div>
            <span class="chip pos">+2pt 环比</span>
          </div>
          <div class="chart-body" id="chartAnalysisOccupancy"></div>
        </section>
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>收入结构</h2>
              <p class="chart-note">本月收入占比 · %</p>
            </div>
          </div>
          <div class="chart-body" id="chartRevenue"></div>
          <div class="legend">
            ${revenueSplit.map((item) => `<span class="legend-item"><span class="legend-swatch" style="background:${item.color}"></span>${esc(item.name)} ${num(item.value)}%</span>`).join('')}
          </div>
        </section>
      </div>

      <div class="chart-grid">
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>近 7 日用电量</h2>
              <p class="chart-note">kWh · 昨日用水 ${num(lastEnergy.water)} 吨</p>
            </div>
            <span class="chip neutral">能耗 ${moneyWan(summary.energyMonth)}</span>
          </div>
          <div class="chart-body" id="chartEnergy"></div>
        </section>
        <section class="chart-panel">
          <div class="chart-head">
            <div>
              <h2>人员负荷</h2>
              <p class="chart-note">按岗位 · 负荷率</p>
            </div>
            <span class="chip indigo">${num(staffLoad.reduce((sum, item) => sum + item.count, 0))} 人</span>
          </div>
          ${barList(staffLoad.map((item) => ({ label: `${item.role} · ${item.count}人`, percent: item.load, value: `${item.load}%`, soft: true })))}
          <p class="chart-note">负荷率超过 85% 的岗位建议增派机动人员。</p>
        </section>
      </div>

      <section class="card table-card">
        <div class="card-head">
          <div>
            <h2>各楼栋运营</h2>
            <p>床位、在住与告警分布</p>
          </div>
          <a class="card-link" href="#/rooms">查看房间</a>
        </div>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>楼栋</th><th class="num">楼层</th><th class="num">房间</th><th class="num">床位</th><th class="num">在住</th><th>入住率</th><th class="num">告警</th></tr>
            </thead>
            <tbody>
              ${buildings.length ? buildings.map((building) => `
                <tr>
                  <td class="strong">${esc(building.name)}</td>
                  <td class="num">${num(building.floors)}</td>
                  <td class="num">${num(building.rooms)}</td>
                  <td class="num">${num(building.capacity)}</td>
                  <td class="num">${num(building.residents)}</td>
                  <td>${building.capacity ? progressCell(building.occupancy) : '<span class="muted">公共配套</span>'}</td>
                  <td class="num ${building.alerts ? 'text-neg' : ''}">${num(building.alerts)}</td>
                </tr>`).join('') : emptyRow(7)}
            </tbody>
          </table>
        </div>
        <div class="table-foot">
          <span>共 ${num(buildings.length)} 栋建筑 · 数据按请求实时计算</span>
          <span class="mono">利润率 ${num(pct(profitWan, revenueWan), 1)}%</span>
        </div>
      </section>`;
  }

  function drawAnalysisCharts() {
    const analysis = store.modules.analysis;
    const occupancyTrend = analysis?.occupancyTrend || [];
    const revenueSplit = (analysis?.revenueSplit || []).map((item, index) => ({
      ...item,
      color: INDIGO_SHADES[index % INDIGO_SHADES.length],
    }));
    const energy = analysis?.energy || [];
    chart('chartAnalysisOccupancy', (el) => drawLineChart(el, {
      labels: occupancyTrend.map((item) => item.month),
      series: [{ name: '入住率', values: occupancyTrend.map((item) => item.rate), color: INDIGO }],
      min: 50,
      max: 90,
      unit: '%',
    }));
    chart('chartRevenue', (el) => drawDonut(el, {
      segments: revenueSplit,
      centerValue: `${((Number(analysis?.summary?.revenueMonth) || 0) / 10000).toFixed(1)}万`,
      centerLabel: '本月收入',
      name: '收入结构',
    }));
    chart('chartEnergy', (el) => drawBarChart(el, {
      labels: energy.map((item) => item.day),
      values: energy.map((item) => item.power),
      max: 1600,
      unit: '',
      name: '用电量',
      highlight: energy.length - 1,
    }));
  }

  CHART_DRAWERS.analysis = drawAnalysisCharts;

  // ------------------------------------------------------------------------
  // 风险热力
  // ------------------------------------------------------------------------
  const RISK_PERIODS = [
    { id: 'today', name: '今日' },
    { id: '7d', name: '近 7 天' },
    { id: '30d', name: '近 30 天' },
  ];
  const RISK_EVENT_TYPES = [
    { id: '', name: '全部' },
    { id: 'fall', name: '跌倒' },
    { id: 'sos', name: 'SOS' },
    { id: 'smoke', name: '烟感' },
    { id: 'fire', name: '火警' },
    { id: 'sensor', name: '传感器' },
    { id: 'security', name: '安全' },
    { id: 'other', name: '其他' },
  ];
  const EVENT_TYPE_CN = { fall: '跌倒', sos: 'SOS', smoke: '烟感', fire: '火警', sensor: '传感器', security: '安全', workorder: '工单', other: '其他' };
  const riskColor = (n) => (n >= 3 ? '#ef4444' : n === 2 ? '#f59e0b' : '#10b981');

  function renderRisk() {
    if (!store.risk) return loadingState('正在加载风险热力图…');
    const rows = store.risk;
    const total = rows.reduce((s, r) => s + (Number(r.event_count) || 0), 0);
    const top = rows[0];
    const period = store.filters.riskPeriod;
    const type = store.filters.riskType;
    const maxCount = Math.max(1, ...rows.map((r) => Number(r.event_count) || 0));

    // 世界坐标 → SVG 坐标
    const W = 560, H = 500;
    const sx = (x) => 40 + ((Number(x) + 120) / 240) * (W - 80);
    const sz = (z) => 30 + ((Number(z) + 100) / 200) * (H - 60);
    const dots = rows.filter((r) => r.x != null && r.z != null).map((r) => {
      const n = Number(r.event_count) || 0;
      const rad = 6 + Math.min(n, 6) * 3.2;
      const types = String(r.event_types || '').split(',').filter(Boolean).map((t) => EVENT_TYPE_CN[t] || t).join('、');
      return `<g>
        <circle cx="${sx(r.x)}" cy="${sz(r.z)}" r="${rad + 6}" fill="${riskColor(n)}" opacity="0.12"/>
        <circle cx="${sx(r.x)}" cy="${sz(r.z)}" r="${rad}" fill="${riskColor(n)}" opacity="0.55" stroke="${riskColor(n)}" stroke-width="1.5"/>
        <title>${esc(r.space_id)} ${esc(r.name || '')} · ${n} 起 · ${esc(types)}</title>
      </g>`;
    }).join('');

    const rankRows = rows.slice(0, 12).map((r, i) => {
      const n = Number(r.event_count) || 0;
      const types = String(r.event_types || '').split(',').filter(Boolean).map((t) => EVENT_TYPE_CN[t] || t).join('、');
      return `<tr>
        <td class="mono muted">${i + 1}</td>
        <td class="strong">${esc(r.space_id)}</td>
        <td>${esc(r.name || '—')}</td>
        <td>${esc(types || '—')}</td>
        <td class="mono" style="text-align:right;color:${riskColor(n)};font-weight:700">${n}</td>
        <td style="width:160px"><div class="risk-bar"><i style="width:${Math.round((n / maxCount) * 100)}%;background:${riskColor(n)}"></i></div></td>
      </tr>`;
    }).join('') || emptyRow(6, '当前筛选范围内没有风险事件');

    return `
      <div class="kpi-grid">
        ${kpiCard({ label: '风险事件总数', value: num(total), unit: '起', chipText: period === 'today' ? '今日' : period === '7d' ? '近7天' : '近30天', tone: 'indigo', foot: `覆盖 ${num(rows.length)} 个空间` })}
        ${kpiCard({ label: '最高风险空间', value: top ? esc(top.space_id) : '—', unit: '', chipText: top ? `${num(top.event_count)} 起` : '无', tone: 'neg', foot: top ? esc(top.name || '') : '暂无事件' })}
        ${kpiCard({ label: '高风险空间', value: num(rows.filter((r) => (Number(r.event_count) || 0) >= 3).length), unit: '个', chipText: '≥3 起', tone: 'neg', foot: '建议重点巡查' })}
        ${kpiCard({ label: '有风险空间占比', value: num(rows.length), unit: '个', chipText: '空间', tone: 'neutral', foot: '按事件发生空间聚合' })}
      </div>

      <div class="risk-grid">
        <section class="card risk-map-card">
          <div class="card-head">
            <div>
              <h2>空间风险热力分布</h2>
              <p>圆点大小与颜色表示事件数量，点击悬停查看明细</p>
            </div>
          </div>
          <div class="filter-bar">
            ${RISK_PERIODS.map((p) => `<button class="filter-chip ${period === p.id ? 'active' : ''}" type="button" data-filter="riskPeriod" data-value="${p.id}">${p.name}</button>`).join('')}
            <span class="spacer"></span>
            ${RISK_EVENT_TYPES.map((t) => `<button class="filter-chip ${type === t.id ? 'active' : ''}" type="button" data-filter="riskType" data-value="${t.id}">${t.name}</button>`).join('')}
          </div>
          <div class="risk-map-wrap">
            <div class="risk-legend">
              <span><i style="background:#10b981"></i>1 起</span>
              <span><i style="background:#f59e0b"></i>2 起</span>
              <span><i style="background:#ef4444"></i>≥3 起</span>
            </div>
            <svg class="risk-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="空间风险热力分布图">
              <rect x="0" y="0" width="${W}" height="${H}" rx="16" fill="#f9fafb"/>
              ${[1,2,3,4,5].map((i)=>`<line x1="40" y1="${30 + i*(H-60)/6}" x2="${W-40}" y2="${30 + i*(H-60)/6}" stroke="#eef2f7" stroke-width="1"/>`).join('')}
              ${dots || `<text x="${W/2}" y="${H/2}" text-anchor="middle" fill="#9ca3af" font-size="13">当前筛选范围内没有风险事件</text>`}
            </svg>
          </div>
        </section>

        <section class="card table-card risk-rank-card">
          <div class="card-head">
            <div><h2>空间风险排行</h2><p>按事件数量降序，前 12</p></div>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>#</th><th>空间</th><th>名称</th><th>事件类型</th><th style="text-align:right">事件数</th><th>强度</th></tr></thead>
              <tbody>${rankRows}</tbody>
            </table>
          </div>
        </section>
      </div>`;
  }

  // ------------------------------------------------------------------------
  // 系统设置
  // ------------------------------------------------------------------------
  function renderSettings() {
    const settings = store.settings;
    return `
      <div class="settings-grid">
        <section class="card card-pad stack-16">
          <div>
            <h2 class="section-title">数据与刷新</h2>
            <p class="hint">设置保存在当前浏览器，不会写入后端。</p>
          </div>
          <form id="settingsForm" class="stack-16">
            <div class="form-grid">
              <label class="field">
                <span class="field-label">API 地址</span>
                <input class="input" name="apiBase" type="url" value="${esc(settings.apiBase)}" placeholder="http://127.0.0.1:5000" />
              </label>
              <label class="field">
                <span class="field-label">3D 数字孪生地址</span>
                <input class="input" name="twinUrl" type="url" value="${esc(settings.twinUrl)}" placeholder="http://localhost:5174/" />
              </label>
              <label class="field">
                <span class="field-label">告警处理人</span>
                <input class="input" name="handler" type="text" maxlength="20" value="${esc(settings.handler)}" placeholder="运营后台" />
              </label>
              <label class="field">
                <span class="field-label">核心刷新间隔（秒）</span>
                <input class="input" name="coreInterval" type="number" min="1" max="60" step="1" value="${esc(settings.coreInterval)}" />
              </label>
              <label class="field">
                <span class="field-label">模块刷新间隔（秒）</span>
                <input class="input" name="moduleInterval" type="number" min="3" max="120" step="1" value="${esc(settings.moduleInterval)}" />
              </label>
              <div class="field">
                <span class="field-label">自动刷新</span>
                <label class="switch">
                  <input type="checkbox" name="autoRefresh" ${settings.autoRefresh ? 'checked' : ''} />
                  <span class="switch-track"><span class="switch-thumb"></span></span>
                  <span class="switch-text">开启后按间隔静默更新</span>
                </label>
              </div>
            </div>
            <div class="form-actions">
              <button class="btn btn-primary" type="submit" data-action="save-settings">保存设置</button>
              <button class="btn btn-ghost" type="button" data-action="test-api">测试连接</button>
              <button class="btn btn-ghost" type="button" data-action="reset-settings">恢复默认</button>
            </div>
          </form>
        </section>

        <section class="card card-pad">
          <h2 class="section-title">系统信息</h2>
          <div class="kv-list">
            <div class="kv-row"><span>数据源</span><strong class="mono">${esc(API_BASE.replace(/^https?:\/\//, ''))}</strong></div>
            <div class="kv-row"><span>后端状态</span><strong>${store.connected ? '<span class="text-pos">已连接</span>' : '<span class="text-neg">未连接</span>'}</strong></div>
            <div class="kv-row"><span>最近同步</span><strong class="mono">${esc(store.lastSync || '--:--:--')}</strong></div>
            <div class="kv-row"><span>告警处理人</span><strong>${esc(settings.handler)}</strong></div>
            <div class="kv-row"><span>状态链</span><strong>待处置 → 已派单 → 处理中 → 待复核 → 已闭环</strong></div>
            <div class="kv-row"><span>前端版本</span><strong class="mono">v1.0.0</strong></div>
          </div>
          <div class="rule-note">
            <strong>约定</strong>
            <p>后台只读写告警状态、呼叫记录与模拟告警，不修改房间与住客基础档案。所有时间均为本地时间。</p>
          </div>
        </section>
      </div>

      <section class="card card-pad">
        <h2 class="section-title">接口清单</h2>
        <div class="api-grid">
          <div class="api-item"><span class="mono">GET</span><strong>/api/kpi</strong><small>核心指标</small></div>
          <div class="api-item"><span class="mono">GET</span><strong>/api/alerts</strong><small>告警列表</small></div>
          <div class="api-item"><span class="mono">POST</span><strong>/api/alerts/&lt;id&gt;/status</strong><small>推进告警状态</small></div>
          <div class="api-item"><span class="mono">GET</span><strong>/api/rooms</strong><small>房间与住客</small></div>
          <div class="api-item"><span class="mono">POST</span><strong>/api/call</strong><small>房间呼叫</small></div>
          <div class="api-item"><span class="mono">POST</span><strong>/api/alerts</strong><small>模拟告警</small></div>
          <div class="api-item"><span class="mono">GET</span><strong>/api/ingest/status</strong><small>TCP 多源接入状态</small></div>
        </div>
      </section>`;
  }

  // ------------------------------------------------------------------------
  // 抽屉
  // ------------------------------------------------------------------------
  function openDrawer(html) {
    const root = document.getElementById('drawerRoot');
    if (!root) return;
    root.innerHTML = `<div class="drawer-mask" data-action="drawer-close"></div>${html}`;
    document.body.style.overflow = 'hidden';
  }

  function closeDrawer() {
    const root = document.getElementById('drawerRoot');
    if (root) root.innerHTML = '';
    document.body.style.overflow = '';
  }

  function roomDrawerHtml(room) {
    const telemetry = room.telemetry || {};
    const residents = room.residents || [];
    const calls = room.callRecords || [];
    return `
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="房间 ${esc(room.number)} 详情" data-room-drawer="${esc(room.id)}">
        <div class="drawer-head">
          <div>
            <h2>${esc(room.number)} · ${esc(room.type)}</h2>
            <p>${esc(room.buildingName)} · ${categoryChip(room.careCategory)} · ${num(room.floor)}F · ${num(room.area)} ㎡ · 床位 ${num(room.capacity || room.beds)}</p>
          </div>
          <button class="icon-btn" type="button" data-action="drawer-close" aria-label="关闭">
            <svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="drawer-body">
          <section class="drawer-section">
            <h3>实时环境</h3>
            <div class="mini-grid">
              <div class="mini-stat"><span>温度</span><strong>${Number.isFinite(Number(telemetry.temp)) ? Number(telemetry.temp).toFixed(1) : '--'}<small>°C</small></strong></div>
              <div class="mini-stat"><span>湿度</span><strong>${num(telemetry.humidity)}<small>%</small></strong></div>
              <div class="mini-stat"><span>CO₂</span><strong>${num(telemetry.co2)}<small>ppm</small></strong></div>
              <div class="mini-stat"><span>功率</span><strong>${Number.isFinite(Number(telemetry.power)) ? Number(telemetry.power).toFixed(2) : '--'}<small>kW</small></strong></div>
            </div>
          </section>

          <section class="drawer-section">
            <h3>在住长者 · ${residents.length} / ${num(room.capacity || room.beds)}</h3>
            ${residents.length ? `<div class="resident-list">${residents.map((person) => `
              <div class="resident">
                <span class="avatar">${esc(String(person.name || '?').slice(0, 1))}</span>
                <div class="resident-main">
                  <strong>${esc(person.name)} · ${esc(person.bed)}</strong>
                  <span>${esc(person.gender)} · ${num(person.age)} 岁 · ${esc(person.care)} · 入住 ${esc(person.moveIn)}</span>
                </div>
                <span class="chip-group">${careChip(person.care)}${categoryChip(person.careCategory)}</span>
              </div>`).join('')}</div>` : '<p class="hint">房间当前空置，无在住长者。</p>'}
          </section>

          <section class="drawer-section">
            <h3>房间设备 · ${(room.devices || []).length} 类</h3>
            <div class="tag-list">
              ${(room.devices || []).map((device) => `<span class="tag">${esc(device)}</span>`).join('') || '<span class="hint">暂无设备记录</span>'}
            </div>
          </section>

          <section class="drawer-section">
            <h3>呼叫记录</h3>
            ${calls.length ? `<div class="list">${calls.slice(0, 6).map((call) => `
              <div class="list-item">
                <div class="list-main">
                  <strong>${esc(call.id)}</strong>
                  <span>${esc(call.time)} · 房间 ${esc(call.roomNumber || room.number)}</span>
                </div>
                <div class="list-side">${statusChip(call.status)}</div>
              </div>`).join('')}</div>` : '<p class="hint">暂无呼叫记录。发送呼叫后会写入后端房间记录。</p>'}
          </section>
        </div>
        <div class="drawer-foot">
          <button class="btn btn-primary" type="button" data-action="send-call" data-room="${esc(room.id)}">发送呼叫</button>
          <button class="btn btn-ghost" type="button" data-action="sim-alert" data-room="${esc(room.id)}">模拟跌倒告警</button>
          <button class="btn btn-ghost" type="button" data-action="drawer-close">关闭</button>
        </div>
      </aside>`;
  }

  function openRoomDrawer(room) {
    if (!room) return;
    openDrawer(roomDrawerHtml(room));
  }

  // 事件时间线抽屉：展示事件从产生到闭环的处置轨迹
  function eventTimelineHtml(alert, actions) {
    const flowLabel = {
      created: '事件产生', status_change: '状态流转', dispatched: '派单',
      accepted: '接单', processed: '处理', reviewed: '复核', closed: '闭环', comment: '备注',
    };
    const steps = (actions || []).map((a) => {
      const label = flowLabel[a.action_type] || a.action_type || '动作';
      return `
        <li class="timeline-item" data-step>
          <span class="timeline-dot"></span>
          <div class="timeline-main">
            <div class="timeline-head">
              <strong>${esc(label)}</strong>
              <span class="mono muted">${esc(a.created_at || '')}</span>
            </div>
            <p>${esc(a.detail || a.result || '')}</p>
            ${a.actor_name ? `<span class="timeline-actor">操作人：${esc(a.actor_name)}</span>` : ''}
          </div>
        </li>`;
    }).join('');

    return `
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="事件 ${esc(alert.id)} 时间线">
        <div class="drawer-head">
          <div>
            <h2>${esc(alert.type)} · ${esc(alert.roomNumber || alert.roomId)}</h2>
            <p class="muted">事件编号 <span class="mono">${esc(alert.id)}</span> · 当前状态 ${esc(alert.status)}</p>
          </div>
          <button class="icon-btn" type="button" data-action="drawer-close" aria-label="关闭">✕</button>
        </div>
        <div class="drawer-body">
          <section class="drawer-section">
            <h3>事件概要</h3>
            <div class="kv"><span>级别</span><strong>${esc(alert.level)}</strong></div>
            <div class="kv"><span>来源</span><strong>${esc(alert.source || '—')}</strong></div>
            <div class="kv"><span>处理人</span><strong>${esc(alert.handler || '未分配')}</strong></div>
            <div class="kv"><span>触发时间</span><strong class="mono">${esc(alert.time || '—')}</strong></div>
          </section>
          <section class="drawer-section">
            <h3 style="display:flex;justify-content:space-between;align-items:center">处置时间线${steps ? '<button class="btn btn-ghost btn-sm" type="button" data-action="timeline-play">▶ 回放</button>' : ''}</h3>
            ${steps ? `<ol class="timeline">${steps}</ol>` : '<p class="muted">暂无处置记录。该事件可能为演示基线数据，或尚未入库。</p>'}
          </section>
        </div>
        <div class="drawer-foot">
          <button class="btn btn-ghost" type="button" data-action="drawer-close">关闭</button>
        </div>
      </aside>`;
  }

  async function openEventTimeline(alertId, el) {
    const alert = (store.alerts || []).find((a) => a.id === alertId);
    if (!alert) return;
    if (el) { el.disabled = true; el.textContent = '加载中…'; }
    let actions = [];
    try {
      actions = await api(`/api/events/${encodeURIComponent(alertId)}/timeline`);
      if (!Array.isArray(actions)) actions = [];
    } catch (error) {
      actions = [];
    }
    if (el) { el.disabled = false; el.textContent = '时间线'; }
    openDrawer(eventTimelineHtml(alert, actions));
  }

  // 事件时间线回放：逐步骤高亮处置动作
  function playTimeline(btn) {
    const items = Array.from(document.querySelectorAll('#drawerRoot .timeline-item'));
    if (!items.length) return;
    btn.disabled = true;
    btn.textContent = '回放中…';
    items.forEach((it) => it.classList.add('dim'));
    let i = 0;
    const step = () => {
      if (i > 0) items[i - 1].classList.remove('on');
      if (i >= items.length) {
        items.forEach((it) => it.classList.remove('dim', 'on'));
        btn.disabled = false;
        btn.textContent = '▶ 回放';
        return;
      }
      items[i].classList.add('on');
      i += 1;
      setTimeout(step, 900);
    };
    step();
  }

  function healthDrawerHtml(person) {
    return `
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(person.name)} 健康档案">
        <div class="drawer-head">
          <div>
            <h2>${esc(person.name)}</h2>
            <p>${esc(person.roomId)} · ${esc(person.buildingName)} · ${num(person.age)} 岁 · ${esc(person.care)}</p>
          </div>
          <button class="icon-btn" type="button" data-action="drawer-close" aria-label="关闭">
            <svg viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="drawer-body">
          <section class="drawer-section">
            <h3>最近一次体征</h3>
            <div class="mini-grid">
              <div class="mini-stat"><span>心率</span><strong>${num(person.hr)}<small>bpm</small></strong></div>
              <div class="mini-stat"><span>血氧</span><strong>${num(person.spo2)}<small>%</small></strong></div>
              <div class="mini-stat"><span>血压</span><strong>${num(person.sbp)}/${num(person.dbp)}</strong></div>
              <div class="mini-stat"><span>体温</span><strong>${Number(person.temp).toFixed(1)}<small>°C</small></strong></div>
              <div class="mini-stat"><span>睡眠</span><strong>${num(person.sleep, 1)}<small>h</small></strong></div>
              <div class="mini-stat"><span>步数</span><strong>${num(person.steps)}</strong></div>
              <div class="mini-stat"><span>用药依从</span><strong>${num(person.adherence)}<small>%</small></strong></div>
              <div class="mini-stat"><span>风险</span><strong>${riskChip(person.risk)}</strong></div>
            </div>
          </section>
          <section class="drawer-section">
            <h3>健康标签</h3>
            <div class="tag-list">
              ${(person.tags || []).map((tag) => `<span class="tag">${esc(tag)}</span>`).join('') || '<span class="hint">暂无慢病标签</span>'}
            </div>
          </section>
          <section class="drawer-section">
            <h3>随访提示</h3>
            <p class="hint">${person.abnormal ? '存在异常体征，建议 2 小时内复核并记录处置结果。' : '体征平稳，按常规护理计划随访。'} 用药依从率 ${num(person.adherence)}%，${person.adherence < 80 ? '建议提醒家属与护理员共同督促。' : '保持当前用药提醒节奏。'}</p>
          </section>
        </div>
        <div class="drawer-foot">
          <button class="btn btn-primary" type="button" data-action="open-room" data-room="${esc(person.roomId)}">打开所在房间</button>
          <button class="btn btn-ghost" type="button" data-action="drawer-close">关闭</button>
        </div>
      </aside>`;
  }

  async function openRoomById(roomId) {
    if (!roomId) return;
    if (!store.rooms) {
      try { await loadRooms(); } catch (error) { toast('房间数据加载失败', 'error'); return; }
    }
    const room = store.rooms.find((item) => item.id === roomId);
    if (!room) {
      toast(`未找到房间 ${roomId}`, 'error');
      return;
    }
    openRoomDrawer(room);
  }

  // ------------------------------------------------------------------------
  // 操作
  // ------------------------------------------------------------------------
  async function advanceAlert(id, button) {
    const alert = (store.alerts || []).find((item) => item.id === id);
    if (!alert) return;
    const flow = STATUS_FLOW[alert.status];
    if (!flow) return;
    if (button) {
      button.disabled = true;
      button.textContent = '提交中…';
    }
    try {
      await api(`/api/alerts/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        body: JSON.stringify({ status: flow.next, handler: store.settings.handler }),
      });
      toast(`${id} 已更新为「${flow.next}」`);
      await loadCore();
      try { await loadModule('safety', true); } catch (error) { /* 保持列表可用 */ }
      render();
    } catch (error) {
      toast(`告警状态更新失败：${error.message}`, 'error');
      if (button) {
        button.disabled = false;
        button.textContent = flow.label;
      }
    }
  }

  async function sendCall(roomId, button) {
    if (!roomId) return;
    if (button) button.disabled = true;
    try {
      const record = await api('/api/call', {
        method: 'POST',
        body: JSON.stringify({ roomId }),
      });
      const room = (store.rooms || []).find((item) => item.id === roomId);
      if (room) {
        room.callRecords = [record, ...(room.callRecords || [])];
        openRoomDrawer(room);
      }
      toast(`${roomId} 呼叫已发送`);
    } catch (error) {
      toast(`呼叫发送失败：${error.message}`, 'error');
      if (button) button.disabled = false;
    }
  }

  async function simulateAlert(roomId, button) {
    if (!roomId) return;
    if (button) button.disabled = true;
    try {
      const alert = await api('/api/alerts', {
        method: 'POST',
        body: JSON.stringify({ roomId, type: '跌倒告警', level: '紧急', source: '运营后台模拟' }),
      });
      toast(`模拟告警 ${alert.id} 已创建，状态「待处置」`, 'info');
      await loadCore();
      try { await loadModule('safety', true); } catch (error) { /* 保持列表可用 */ }
      render();
    } catch (error) {
      toast(`模拟告警失败：${error.message}`, 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function clearStore() {
    store.kpi = null;
    store.alerts = null;
    store.buildings = null;
    store.modules = { safety: null, health: null, services: null, analysis: null };
    store.moduleAt = { safety: 0, health: 0, services: 0, analysis: 0 };
    store.rooms = null;
    store.lastSync = '';
    store.connected = false;
  }

  async function saveSettings(form) {
    const data = new FormData(form);
    const apiBase = String(data.get('apiBase') || '').trim().replace(/\/+$/, '');
    const twinUrl = String(data.get('twinUrl') || '').trim();
    if (!/^https?:\/\//i.test(apiBase)) {
      toast('API 地址需以 http:// 或 https:// 开头', 'error');
      return;
    }
    const next = {
      apiBase,
      twinUrl: twinUrl || DEFAULTS.twinUrl,
      handler: String(data.get('handler') || '').trim() || DEFAULTS.handler,
      coreInterval: Math.min(60, Math.max(1, Number(data.get('coreInterval')) || DEFAULTS.coreInterval)),
      moduleInterval: Math.min(120, Math.max(3, Number(data.get('moduleInterval')) || DEFAULTS.moduleInterval)),
      autoRefresh: data.get('autoRefresh') === 'on',
    };
    const apiChanged = next.apiBase !== API_BASE;
    store.settings = next;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    API_BASE = next.apiBase;
    if (apiChanged) clearStore();
    startPolling();
    render();
    toast('设置已保存');
    try {
      await loadCore();
      if (apiChanged) await loadRoute(true);
    } catch (error) {
      toast('设置已保存，但后端暂不可用', 'error');
    }
    render();
  }

  async function resetSettings() {
    store.settings = { ...DEFAULTS };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store.settings));
    API_BASE = DEFAULTS.apiBase;
    clearStore();
    startPolling();
    render();
    toast('已恢复默认设置');
    try { await loadCore(); } catch (error) { /* 状态栏提示 */ }
    render();
  }

  async function testApi(button) {
    if (button) button.disabled = true;
    try {
      const result = await api('/api/health');
      toast(`后端连接正常 · 服务时间 ${result.time || '--:--:--'}`);
      setConnected(true);
    } catch (error) {
      toast(`连接失败：${error.message}`, 'error');
      setConnected(false);
    } finally {
      if (button) button.disabled = false;
    }
  }

  // ------------------------------------------------------------------------
  // 事件
  // ------------------------------------------------------------------------
  async function handleAction(element, event) {
    const action = element.dataset.action;
    if (!action) return;

    if (action === 'save-settings') return; // 交给 form submit

    if (action === 'refresh' || action === 'rooms-refresh') {
      event.preventDefault();
      element.disabled = true;
      if (action === 'rooms-refresh') {
        try { await loadRooms(true); toast('房间数据已刷新'); } catch (error) { toast('房间刷新失败', 'error'); }
      } else {
        await loadRoute(true);
        toast(store.connected ? '数据已刷新' : '刷新失败，后端未连接', store.connected ? 'ok' : 'error');
      }
      render();
      return;
    }

    if (action === 'drawer-close') {
      closeDrawer();
      return;
    }

    if (action === 'alert-next') {
      event.preventDefault();
      advanceAlert(element.dataset.id, element);
      return;
    }

    if (action === 'alert-room') {
      event.preventDefault();
      openRoomById(element.dataset.room);
      return;
    }

    if (action === 'alert-timeline') {
      event.preventDefault();
      openEventTimeline(element.dataset.id, element);
      return;
    }

    if (action === 'timeline-play') {
      event.preventDefault();
      playTimeline(element);
      return;
    }

    if (action === 'room-open') {
      event.preventDefault();
      const room = (store.rooms || []).find((item) => item.id === element.dataset.room);
      openRoomDrawer(room);
      return;
    }

    if (action === 'health-detail') {
      event.preventDefault();
      const person = (store.modules.health?.vitals || []).find((item) => item.id === element.dataset.id);
      if (person) openDrawer(healthDrawerHtml(person));
      return;
    }

    if (action === 'open-room') {
      event.preventDefault();
      await openRoomById(element.dataset.room);
      return;
    }

    if (action === 'send-call') {
      event.preventDefault();
      sendCall(element.dataset.room, element);
      return;
    }

    if (action === 'sim-alert') {
      event.preventDefault();
      simulateAlert(element.dataset.room, element);
      return;
    }

    if (action === 'rooms-page') {
      event.preventDefault();
      store.filters.roomsPage = Number(element.dataset.page) || 1;
      render();
      return;
    }

    if (action === 'health-page') {
      event.preventDefault();
      store.filters.healthPage = Number(element.dataset.page) || 1;
      render();
      return;
    }

    if (action === 'test-api') {
      event.preventDefault();
      testApi(element);
      return;
    }

    if (action === 'reset-settings') {
      event.preventDefault();
      resetSettings();
    }
  }

  document.addEventListener('click', (event) => {
    const actionEl = event.target.closest('[data-action]');
    if (actionEl) {
      handleAction(actionEl, event);
      return;
    }
    const filterEl = event.target.closest('[data-filter]');
    if (!filterEl) return;
    const key = filterEl.dataset.filter;
    const value = filterEl.dataset.value;
    if (key === 'alertStatus') store.filters.alertStatus = value;
    if (key === 'deviceStatus') store.filters.deviceStatus = value;
    if (key === 'healthRisk') { store.filters.healthRisk = value; store.filters.healthPage = 1; }
    if (key === 'roomsCategory') { store.filters.roomsCategory = value; store.filters.roomsBuilding = '全部'; store.filters.roomsFloor = '全部'; store.filters.roomsPage = 1; }
    if (key === 'roomsBuilding') { store.filters.roomsBuilding = value; store.filters.roomsFloor = '全部'; store.filters.roomsPage = 1; }
    if (key === 'riskPeriod') { store.filters.riskPeriod = value; loadRisk().then(render).catch(render); return; }
    if (key === 'riskType') { store.filters.riskType = value; loadRisk().then(render).catch(render); return; }
    render();
  });

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (target.id === 'roomsFloor') {
      store.filters.roomsFloor = target.value;
      store.filters.roomsPage = 1;
      render();
    }
  });

  document.addEventListener('input', (event) => {
    if (event.target.id === 'roomsSearch') {
      store.filters.roomsQuery = event.target.value;
      store.filters.roomsPage = 1;
      rerenderKeepFocus();
    }
  });

  document.addEventListener('submit', async (event) => {
    if (event.target.id === 'loginForm') {
      event.preventDefault();
      await handleLoginSubmit();
      return;
    }
    if (event.target.id === 'settingsForm') {
      event.preventDefault();
      saveSettings(event.target);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeDrawer();
  });

  window.addEventListener('hashchange', async () => {
    route = parseRoute();
    closeDrawer();
    render();
    window.scrollTo({ top: 0, behavior: 'auto' });
    await loadRoute(false);
  });

  window.addEventListener('resize', debounce(() => {
    if (route === 'settings') return;
    if (!isEditing()) render();
  }, 200));

  // ------------------------------------------------------------------------
  // 启动
  // ------------------------------------------------------------------------
  async function bootApp() {
    route = parseRoute();
    if (!location.hash) history.replaceState(null, '', '#/dashboard');
    updateChrome();
    render();
    startPolling();
    await loadRoute(false);
  }

  async function initAuth() {
    if (!getToken()) {
      showLogin();
      return;
    }
    try {
      const data = await api('/api/auth/me');
      currentUser = data.user;
      setAdminUser();
      hideLogin();
      await bootApp();
    } catch (error) {
      if (error.message === '登录已失效') return; // api() 已切换到登录页
      showLogin('无法连接后端，请确认 5000 端口服务已启动');
    }
  }

  document.getElementById('adminLogout')?.addEventListener('click', async () => {
    await logoutRequest();
    currentUser = null;
    showLogin('已安全退出');
  });

  initAuth();
})();
