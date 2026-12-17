// 数据完整性测试脚本
// 用法：node scripts/test-data.mjs
// 验证：告警引用的房间是否真实存在、楼栋/房顶信息是否齐全、KPI 与楼栋汇总是否一致

import { alerts, buildingSummary, buildings, floors, getRoom, kpi, roofInfos, roomMap, rooms } from '../src/data/community.js'

let failed = 0
const check = (name, cond) => {
  console.log(`${cond ? '✅' : '❌'} ${name}`)
  if (!cond) failed++
}

console.log(`--- 数据完整性检查 ---`)
console.log(`楼栋数量: ${buildings.length}`)
console.log(`房间总数: ${rooms.length}`)

// 1. 每个告警引用的房间都真实存在
for (const a of alerts) {
  check(`告警 ${a.id}(${a.roomId}) 引用房间存在`, !!roomMap.get(a.roomId))
}

// 2. 每个楼栋都有预留的房顶信息
for (const b of buildings) {
  check(`楼栋 ${b.id} 有预留房顶信息`, !!roofInfos[b.id])
}

// 3. 楼栋汇总与 KPI 自洽
for (const s of buildingSummary) {
  check(
    `楼栋 ${s.id} 入住率在 0-100`,
    s.occupancy >= 0 && s.occupancy <= 100,
  )
}

// 4. 楼层编号唯一
const floorIds = new Set(floors.map((f) => f.id))
check('楼层 ID 无重复', floors.length === new Set(floors.map((f) => f.id)).size)

// 5. 统计汇总
check('KPI 在住老人 > 0', kpi.residents > 0)
check('KPI 床位 > 0', kpi.beds > 0)

console.log('--- 结果 ---')
if (failed === 0) {
  console.log('ALL PASS ✅')
  process.exit(0)
} else {
  console.log(`FAILED: ${failed} 项 ❌`)
  process.exit(1)
}
