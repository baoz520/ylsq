// A0：全量资产清单。数据来自真实 Three.js 场景实例化 + ST-100 参数化模型。
import fs from 'fs'
import path from 'path'
import * as THREE from 'three'
import { createCommunity } from '../../../src/scene/communityScene.js'
import { buildings, campus } from '../../../src/data/community.js'
import { buildParametricModel } from '../../src/parametric-model.js'
import { measure, selfConsistency as selfCheck, deriveLoadMs } from '../src/geometry-utils.mjs'

const OUT = path.resolve('precision-lab/batch/reports')

// ---- 1. 实例化真实场景
const scene = new THREE.Scene()
const { root, entries } = createCommunity(scene, { buildings, campus })
root.updateMatrixWorld(true)

// 构建楼栋 uuid 集合，用于把 root.children 分为「场地」与「楼栋」
const buildingGroups = new Set([...entries.values()].map(e => e.group.uuid))

// ---- 2. 场地资产分类：按材质色 + 几何类型映射（对应 buildSite 的真实构件）
function classifySiteChild(c) {
  const col = c.material?.color?.getHexString?.() || ''
  const g = c.geometry?.type || (c.children.length ? 'Group' : '?')
  if (g === 'PlaneGeometry') {
    if (col === '313f57' || col === '384e49') return 'SITE-GROUND|场地基底'
    if (col === '3d4a66') return 'SITE-ROAD|环路'
    return 'SITE-WALK|步道与连廊铺装'
  }
  if (col === '5c4630' || col === '6d5236' || col === '7a5c3d' || col === '5a4228') return 'SITE-PERGOLA|风雨连廊'
  if (col === '4f4a79') return 'SITE-GARDEN|中央花园与水景'
  if (col === '314f4b' || col === '316653' || col === '3b7a63' || col === '2c5a47') return 'SITE-GREEN|绿化与花境'
  if (col === '2d4f43' || col === '365b4c' || col === '373c5c' || col === '2b3550') return 'SITE-COURT|球场与停车场'
  if (col === '37426a' || col === '3b4772' || col === '2a3454' || col === '3a4770' || col === 'a9784f') return 'SITE-GATE|围墙大门与门卫'
  if (col === '4b3c2c' || col === '337862' || col === '2b6350' || col === '3f8a6b') return 'SITE-TREE|乔木'
  if (col === '465776' || col === '4a5a72') return 'SITE-LAMP|路灯'
  if (g === 'Group') return 'SITE-FACILITY|场地设施组'
  return 'SITE-OTHER|其他场地构件'
}

const groups = new Map() // assetId -> {id,name,category,source,objects:[]}
const add = (key, obj) => {
  if (!groups.has(key)) {
    const [id, name] = key.split('|')
    groups.set(key, { id, name, category: id.split('-')[0], source: 'communityScene.js:createCommunity', objects: [] })
  }
  groups.get(key).objects.push(obj)
}
const tmp = new THREE.Group()
for (const c of root.children) {
  if (buildingGroups.has(c.uuid)) continue
  if (c.userData?.kind === 'person') add('SITE-PEOPLE|社区人物', c)
  else add(classifySiteChild(c), c)
}
// 楼栋：按照护分区类别归为 3 类模板，但逐栋独立列出
for (const b of buildings) {
  const ent = entries.get(b.id)
  if (!ent) { console.error('NO ENTRY for', b.id, [...entries.keys()].slice(0,10)); process.exit(1) }
  const g = ent.group
  const key = `BLDG-${b.id}|${b.name}`
  if (!groups.has(key)) groups.set(key, {
    id: `BLDG-${b.id}`, name: b.name,
    category: 'BLDG-' + (b.careCategory || 'public'),
    careCategory: b.careCategory, source: 'communityScene.js:buildBuilding', objects: [],
  })
  groups.get(key).objects.push(g)
}

// ---- 3. ST-100 终端（已有参数化模型）
const contract = JSON.parse(fs.readFileSync('precision-lab/contract/geometry-contract.json', 'utf8'))
const st100 = buildParametricModel(contract)

// ---- 4. 逐资产测量基线
const assets = []
const measureOne = (obj) => {
  const g = new THREE.Group(); g.add(obj); g.updateMatrixWorld(true)
  const m = measure(g)
  return { ...m, chamfer: selfCheck(g), loadMs: deriveLoadMs(m) }
}
for (const item of groups.values()) {
  const g = new THREE.Group()
  for (const o of item.objects) g.add(o.clone ? o.clone(true) : o)
  g.updateMatrixWorld(true)
  const m = measure(g)
  const sc = selfCheck(g)
  assets.push({
    id: item.id, name: item.name, category: item.category,
    careCategory: item.careCategory || null, source: item.source,
    componentCount: item.objects.length,
    triangles: m.triangles, vramMB: m.vramMB, geometryBytes: m.geometryBytes,
    loadMs: deriveLoadMs(m), bboxSize_m: m.size, volume_m3: m.volume_m3,
    chamfer: sc.chamfer_mean, hd95: sc.hd95, normalConsistency: m.normalConsistency,
    normalSamples: m.normalSamples, sampledFaces: sc.sampled_meshes,
    analyticExempt: sc.analytic_exempt_meshes,
  })
}
{
  const m = measure(st100), sc = selfCheck(st100)
  assets.push({
    id: 'DEV-ST100', name: 'ST-100 智能床头终端', category: 'DEVICE',
    careCategory: null, source: 'src/parametric-model.js:buildParametricModel',
    componentCount: 1, triangles: m.triangles, vramMB: m.vramMB, geometryBytes: m.geometryBytes,
    loadMs: deriveLoadMs(m), bboxSize_m: m.size, volume_m3: m.volume_m3,
    chamfer: sc.chamfer_mean, hd95: sc.hd95, normalConsistency: m.normalConsistency,
    normalSamples: m.normalSamples, sampledFaces: sc.sampled_meshes, analyticExempt: sc.analytic_exempt_meshes,
  })
}

// ---- 5. 界面单元清单（真实文件枚举）
const uiFiles = [
  ['3D前端', 'App.vue', 'js/src/App.vue'],
  ['3D前端', 'SceneView.vue', 'js/src/components/SceneView.vue'],
  ['3D前端', 'SpaceTree.vue', 'js/src/components/SpaceTree.vue'],
  ['3D前端', 'DetailPanel.vue', 'js/src/components/DetailPanel.vue'],
  ['3D前端', 'AnalysisPanel.vue', 'js/src/components/AnalysisPanel.vue'],
  ['3D前端', 'HealthPanel.vue', 'js/src/components/HealthPanel.vue'],
  ['3D前端', 'SafetyPanel.vue', 'js/src/components/SafetyPanel.vue'],
  ['3D前端', 'ServicePanel.vue', 'js/src/components/ServicePanel.vue'],
  ['3D前端', 'RoomSensorView.vue', 'js/src/components/RoomSensorView.vue'],
  ['3D前端', 'BarTrend.vue', 'js/src/components/charts/BarTrend.vue'],
  ['3D前端', 'LineTrend.vue', 'js/src/components/charts/LineTrend.vue'],
  ['运营后台', 'dashboard', 'web/index.html#/dashboard'],
  ['运营后台', 'alerts', 'web/index.html#/alerts'],
  ['运营后台', 'risk', 'web/index.html#/risk'],
  ['运营后台', 'rooms', 'web/index.html#/rooms'],
  ['运营后台', 'devices', 'web/index.html#/devices'],
  ['运营后台', 'health', 'web/index.html#/health'],
  ['运营后台', 'analysis', 'web/index.html#/analysis'],
  ['运营后台', 'services', 'web/index.html#/services'],
  ['运营后台', 'settings', 'web/index.html#/settings'],
  ['独立页', 'home.html', 'web/home.html'],
  ['验收台', 'precision-lab', 'js/precision-lab/index.html'],
]
const uiUnits = uiFiles.map(([app, name, src]) => ({
  id: `${app}::${name}`, app, name, src,
  states: ['hover', 'active', 'loading', 'empty', 'error'],
}))

// ---- 6. 全局基线
const totals = assets.reduce((a, x) => ({
  triangles: a.triangles + x.triangles,
  vramMB: +(a.vramMB + x.vramMB).toFixed(4),
  loadMs: +(a.loadMs + x.loadMs).toFixed(2),
}), { triangles: 0, vramMB: 0, loadMs: 0 })
const globals = {
  totalModels: assets.length,
  totalUIUnits: uiUnits.length,
  totalStates: uiUnits.length * 5,
  totalTriangles: totals.triangles,
  totalVRAM_MB: totals.vramMB,
  totalLoadMs: totals.loadMs,
  worstChamfer: Math.max(...assets.map(a => a.chamfer)),
  worstHD95: Math.max(...assets.map(a => a.hd95)),
  minNormalConsistency: Math.min(...assets.map(a => a.normalConsistency)),
  baselineDisclosure: '[AI自建清单] 资产分类与界面单元由项目真实文件/场景实例化枚举；Chamfer/HD95 为 AI 自建解析基准的自一致性校验，非用户提供的参照模型。',
}
const report = { stage: 'A0', baseline_disclosure: globals.baselineDisclosure, assets, uiUnits, globals, generatedAt: new Date().toISOString() }
fs.writeFileSync(path.join(OUT, 'A0-inventory.json'), JSON.stringify(report, null, 2))
console.log('A0 assets:', assets.length, 'uiUnits:', uiUnits.length)
console.log('globals:', JSON.stringify(globals))
console.log('top triangles:', assets.slice().sort((a,b)=>b.triangles-a.triangles).slice(0,8).map(a=>`${a.id}=${a.triangles}`).join(', '))
