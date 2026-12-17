// ------------------------------------------------------------------
// realismMaterials.js
// 程序化 PBR 材质库（依据已安装技能包：Blender材质与LookDev / Three.js 3D网页 /
// 程序化建模工作流 / 资产优化与游戏就绪）
//
// 设计约束（重要）：
// 1. 纯视觉增强，不改动任何原有 mesh 的几何、坐标、userData、函数签名与返回契约。
// 2. 所有贴图由 Canvas 2D 程序化生成，带可复现种子，无外部资源、无网络依赖。
// 3. 贴图为灰度明暗纹理，与原有 color 相乘，完整保留项目既有配色（含分区标签色）。
// 4. Node 端（无 document，例如批量几何验收脚本）自动降级为纯色材质，不抛错。
// 5. 材质按 kind|color|repeat 缓存复用，控制材质数量与 draw call。
// ------------------------------------------------------------------
import * as THREE from 'three'

export const HAS_DOM = typeof document !== 'undefined' && typeof document.createElement === 'function'

// 可复现随机数（mulberry32）——技能包「程序化建模工作流」要求暴露种子
export function makeRng(seed) {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeed(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

const texCache = new Map()
const matCache = new Map()

// PBR 数值区间参考技能包《Blender材质与LookDev》
const PBR = {
  concrete: { r: 0.9, m: 0.0, b: 0.018 },
  wall: { r: 0.86, m: 0.0, b: 0.022 },
  glass: { r: 0.2, m: 0.28, b: 0.004 },
  roof: { r: 0.8, m: 0.06, b: 0.03 },
  grass: { r: 0.95, m: 0.0, b: 0.035 },
  road: { r: 0.92, m: 0.0, b: 0.014 },
  pave: { r: 0.86, m: 0.0, b: 0.02 },
  wood: { r: 0.62, m: 0.0, b: 0.022 },
  foliage: { r: 0.9, m: 0.0, b: 0.03 },
  water: { r: 0.14, m: 0.3, b: 0.008 },
  stone: { r: 0.88, m: 0.0, b: 0.02 },
}

const DEFAULT_REPEAT = {
  concrete: [8, 8], wall: [3, 2], glass: [1, 1], roof: [4, 3],
  grass: [40, 36], road: [10, 2], pave: [8, 4], wood: [2, 1],
  foliage: [1, 1], water: [3, 3], stone: [4, 4],
}

// -------------------------------------------------- 程序化贴图绘制
function paint(g, s, kind, rnd) {
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, s, s)
  switch (kind) {
    case 'wall': {
      // 外墙涂料：细颗粒 + 横向板缝 + 错缝竖线 + 轻微污渍
      for (let i = 0; i < 2400; i++) {
        const v = 202 + Math.floor(rnd() * 53)
        g.fillStyle = `rgb(${v},${v},${v})`
        g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2)
      }
      g.strokeStyle = 'rgba(140,140,140,0.34)'
      g.lineWidth = 1
      for (let y = 0; y <= s; y += 32) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke()
      }
      for (let row = 0; row < s / 32; row++) {
        const off = row % 2 ? 32 : 0
        for (let x = off; x < s; x += 64) {
          g.beginPath(); g.moveTo(x, row * 32); g.lineTo(x, row * 32 + 32); g.stroke()
        }
      }
      const grd = g.createLinearGradient(0, s * 0.72, 0, s)
      grd.addColorStop(0, 'rgba(120,120,120,0)')
      grd.addColorStop(1, 'rgba(120,120,120,0.22)')
      g.fillStyle = grd; g.fillRect(0, s * 0.72, s, s * 0.28)
      break
    }
    case 'glass': {
      // 玻璃：斜向天光反射 + 高光带 + 窗格暗线
      const grd = g.createLinearGradient(0, 0, s, s)
      grd.addColorStop(0, '#f4f7fb')
      grd.addColorStop(0.32, '#c6d3e2')
      grd.addColorStop(0.55, '#ffffff')
      grd.addColorStop(1, '#cbd8e6')
      g.fillStyle = grd; g.fillRect(0, 0, s, s)
      g.fillStyle = 'rgba(255,255,255,0.5)'
      g.beginPath()
      g.moveTo(0, s * 0.18); g.lineTo(s * 0.42, 0)
      g.lineTo(s * 0.62, 0); g.lineTo(0, s * 0.44)
      g.fill()
      g.strokeStyle = 'rgba(88,100,118,0.45)'
      g.lineWidth = 3
      g.strokeRect(2, 2, s - 4, s - 4)
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(s / 2, 0); g.lineTo(s / 2, s)
      g.moveTo(0, s / 2); g.lineTo(s, s / 2)
      g.stroke()
      break
    }
    case 'roof': {
      // 瓦屋顶：横向瓦垄 + 竖向导水线
      for (let y = 0; y < s; y += 12) {
        g.fillStyle = (y / 12) % 2 ? '#e9e9e9' : '#fafafa'
        g.fillRect(0, y, s, 12)
        g.strokeStyle = 'rgba(130,130,130,0.42)'
        g.lineWidth = 1
        g.beginPath(); g.moveTo(0, y + 12); g.lineTo(s, y + 12); g.stroke()
      }
      g.strokeStyle = 'rgba(150,150,150,0.26)'
      for (let x = 0; x < s; x += 24) {
        g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 6, s); g.stroke()
      }
      break
    }
    case 'grass': {
      // 草坪：多尺度草叶 + 斑驳
      for (let i = 0; i < 5400; i++) {
        const v = 192 + Math.floor(rnd() * 63)
        g.strokeStyle = `rgb(${v},${v},${v})`
        g.lineWidth = 1
        const x = rnd() * s, y = rnd() * s
        g.beginPath(); g.moveTo(x, y)
        g.lineTo(x + (rnd() - 0.5) * 3, y - 2 - rnd() * 4)
        g.stroke()
      }
      break
    }
    case 'road': {
      // 沥青：细骨料颗粒
      for (let i = 0; i < 3000; i++) {
        const v = 198 + Math.floor(rnd() * 57)
        g.fillStyle = `rgb(${v},${v},${v})`
        g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2)
      }
      break
    }
    case 'pave': {
      // 铺装：错缝方砖
      g.strokeStyle = 'rgba(140,140,140,0.4)'
      g.lineWidth = 2
      for (let y = 0; y <= s; y += 32) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke()
      }
      for (let row = 0; row < s / 32; row++) {
        const off = row % 2 ? 16 : 0
        for (let x = off; x <= s; x += 32) {
          g.beginPath(); g.moveTo(x, row * 32); g.lineTo(x, row * 32 + 32); g.stroke()
        }
      }
      for (let i = 0; i < 900; i++) {
        const v = 208 + Math.floor(rnd() * 47)
        g.fillStyle = `rgb(${v},${v},${v})`
        g.fillRect(rnd() * s, rnd() * s, 1, 1)
      }
      break
    }
    case 'wood': {
      // 木纹：竖向贝塞尔纹理
      for (let i = 0; i < 80; i++) {
        const x = rnd() * s
        const v = 148 + Math.floor(rnd() * 62)
        g.strokeStyle = `rgba(${v},${v},${v},0.34)`
        g.lineWidth = 0.6 + rnd() * 1.2
        g.beginPath(); g.moveTo(x, 0)
        g.bezierCurveTo(x + 9, s * 0.3, x - 9, s * 0.7, x, s)
        g.stroke()
      }
      break
    }
    case 'foliage': {
      // 叶簇：椭圆叶片 + 明暗变化
      for (let i = 0; i < 2000; i++) {
        const v = 190 + Math.floor(rnd() * 65)
        g.fillStyle = `rgb(${v},${v},${v})`
        g.beginPath()
        g.ellipse(rnd() * s, rnd() * s, 1 + rnd() * 3, 1 + rnd() * 2, rnd() * Math.PI, 0, Math.PI * 2)
        g.fill()
      }
      break
    }
    case 'water': {
      // 水面：正弦波纹
      for (let i = 0; i < 44; i++) {
        g.strokeStyle = `rgba(255,255,255,${0.05 + rnd() * 0.13})`
        g.lineWidth = 1 + rnd() * 2
        const y = rnd() * s
        g.beginPath(); g.moveTo(0, y)
        for (let x = 0; x <= s; x += 8) g.lineTo(x, y + Math.sin(x * 0.08 + i) * 3)
        g.stroke()
      }
      break
    }
    case 'stone':
    case 'concrete':
    default: {
      for (let i = 0; i < 1900; i++) {
        const v = 203 + Math.floor(rnd() * 52)
        g.fillStyle = `rgb(${v},${v},${v})`
        g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2)
      }
      break
    }
  }
}

function makeTexture(kind, repeat) {
  if (!HAS_DOM) return null
  const key = `${kind}|${repeat[0]}x${repeat[1]}`
  if (texCache.has(key)) return texCache.get(key)
  const size = 256
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  const g = cv.getContext('2d')
  paint(g, size, kind, makeRng(hashSeed(kind)))
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(repeat[0], repeat[1])
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  texCache.set(key, t)
  return t
}

/**
 * 取得带程序化 PBR 贴图的共享材质。
 * Node 端（无 DOM）自动退化为等价的纯色 MeshStandardMaterial。
 */
export function surface(kind, color, opts = {}) {
  const spec = PBR[kind] || PBR.concrete
  const repeat = opts.repeat || DEFAULT_REPEAT[kind] || [1, 1]
  const key = [
    kind, color, repeat.join(','),
    opts.roughness, opts.metalness, opts.bumpScale,
    opts.emissive, opts.emissiveIntensity, opts.opacity, opts.side,
  ].join('|')
  if (matCache.has(key)) return matCache.get(key)

  const params = {
    color,
    roughness: opts.roughness ?? spec.r,
    metalness: opts.metalness ?? spec.m,
  }
  const map = makeTexture(kind, repeat)
  if (map) {
    params.map = map
    const bump = map.clone()
    bump.colorSpace = THREE.NoColorSpace
    bump.needsUpdate = true
    params.bumpMap = bump
    params.bumpScale = opts.bumpScale ?? spec.b
  }
  if (opts.emissive) {
    params.emissive = new THREE.Color(opts.emissive)
    params.emissiveIntensity = opts.emissiveIntensity ?? 0.3
  }
  if (opts.transparent) {
    params.transparent = true
    params.opacity = opts.opacity ?? 1
    params.depthWrite = false
  }
  if (opts.side != null) params.side = opts.side

  const m = new THREE.MeshStandardMaterial(params)
  matCache.set(key, m)
  return m
}

/**
 * 把程序化 PBR 贴图「叠加」到一个已存在的材质上，不改动它的 color / emissive /
 * transparent / opacity 等任何视觉语义。用于楼层内景房间地板：颜色仍由
 * getRoomColor / updateRoomColors 全权决定，这里只补表面质感。
 * bump 纹理同样走缓存，避免定时刷新时反复创建 GPU 纹理。
 */
const bumpCache = new Map()
function getBumpTexture(kind, repeat) {
  const map = makeTexture(kind, repeat)
  if (!map) return null
  const key = `${kind}|${repeat[0]}x${repeat[1]}`
  if (bumpCache.has(key)) return bumpCache.get(key)
  const bump = map.clone()
  bump.colorSpace = THREE.NoColorSpace
  bump.needsUpdate = true
  bumpCache.set(key, bump)
  return bump
}

export function applySurfaceToMaterial(material, kind = 'pave', opts = {}) {
  if (!material || !HAS_DOM) return material
  const repeat = opts.repeat || DEFAULT_REPEAT[kind] || [1, 1]
  const spec = PBR[kind] || PBR.concrete
  material.map = makeTexture(kind, repeat)
  material.bumpMap = getBumpTexture(kind, repeat)
  if (material.map) {
    material.bumpScale = opts.bumpScale ?? spec.b
    material.roughness = opts.roughness ?? spec.r
    material.metalness = opts.metalness ?? spec.m
    material.needsUpdate = true
  }
  return material
}

/** 供验收报告使用的统计信息 */
export function materialStats() {
  return {
    hasDOM: HAS_DOM,
    textureCount: texCache.size,
    materialCount: matCache.size,
    textureSize: 256,
    estimatedTextureMB: +(texCache.size * 256 * 256 * 4 / 1048576).toFixed(3),
  }
}
