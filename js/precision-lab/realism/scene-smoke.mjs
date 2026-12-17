import * as THREE from 'three'
import { createCommunity } from '../../src/scene/communityScene.js'
import { buildings, campus } from '../../src/data/community.js'
const w = createCommunity(new THREE.Scene(), { buildings, campus })
console.log('entries', w.entries.size, 'labels', w.labels.length, 'walkers', w.walkers.length)
console.log('realism', JSON.stringify(w.__realism))
// 校验拾取链：抽一个楼层 mesh 的 userData
let floorMesh = null
w.root.traverse(o => { if (!floorMesh && o.isMesh && o.userData && o.userData.kind === 'floor') floorMesh = o })
console.log('floor sample', floorMesh?.userData)
