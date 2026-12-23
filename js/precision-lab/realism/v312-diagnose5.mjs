import * as THREE from 'three'
import * as community from '../../src/data/community.js'
import { createCommunity } from '../../src/scene/communityScene.js'

const scene = new THREE.Scene()
const world = createCommunity(scene, community)
const t = world.traffic, gs = world.groundSystem
for (let s = 0; s < 2000; s++) { t.update(0.05); world.peopleSystem.update(0.05) }
const v = t.vehicles[Number(process.env.INDEX ?? 3)]
const occ = t.canOccupy
t.canOccupy = (a, b, c) => { const r = occ(a, b, c); console.log('OCC', r, b.x.toFixed(3), b.z.toFixed(3), c.toFixed(3)); return r }
const place = gs.placeAtWorldXZ.bind(gs)
gs.placeAtWorldXZ = (o, x, z, opt) => { const r = place(o, x, z, opt); console.log('PLACE', r, x.toFixed(3), z.toFixed(3), opt?.zone); return r }
console.log('BEFORE', v.distance, v.speed)
t.updateVehicle(v, 0.05)
console.log('AFTER', v.distance, v.speed)
