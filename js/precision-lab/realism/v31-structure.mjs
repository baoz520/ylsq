import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const stats = {
  peopleSystem: !!world.peopleSystem,
  peopleCount: world.peopleSystem?.people.length || 0,
  walkersLegacy: world.walkers?.length || 0,
  humanRoots: 0,
  premiumBeds: 0,
  landscapeTrees: 0,
  flowerBeds: 0,
  gardenBenches: 0,
  pergolas: 0,
  decorativeMeshes: 0,
}
world.root.traverse((o) => {
  if (o.name?.startsWith('life-human-')) stats.humanRoots++
  if (o.name === 'premium-nursing-bed') stats.premiumBeds++
})
// createLandscapeTree 返回的 Group 含 1 个圆柱树干 + 5 根 + 24 树冠：以带 8 子树枝的 group 判定
let treeGroups = 0
world.root.traverse((o) => {
  if (!o.isGroup || !o.children.length) return
  const icos = o.children.filter(c => c.isMesh && c.geometry?.type === 'IcosahedronGeometry').length
  if (icos >= 24) treeGroups++
})
stats.landscapeTrees = treeGroups
console.log(JSON.stringify(stats, null, 2))
