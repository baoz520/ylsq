import * as THREE from 'three'

export function createSeatAnchor(
  seat,
  options = {}
) {
  const {
    x = 0,
    y = 0.47,
    z = 0,
    rotationY = 0
  } = options

  const anchor = new THREE.Group()

  anchor.name = 'seat-anchor'

  anchor.position.set(x, y, z)

  anchor.rotation.y = rotationY

  seat.add(anchor)

  return anchor
}

export function bindHumanToSeat(
  human,
  anchor,
  options = {}
) {
  if (!human?.root || !human?.body || !anchor) {
    throw new Error('座椅绑定参数不完整')
  }

  const root = human.root

  const {
    seatContactHeight = 0.09,
    forwardOffset = 0
  } = options

  const scaleY = root.scale.y

  const hipHeight =
    human.body.position.y * scaleY

  anchor.add(root)

  root.position.set(
    0,

    -hipHeight + seatContactHeight * scaleY,

    forwardOffset
  )

  root.rotation.set(0, 0, 0)

  root.userData.seated = true

  root.userData.seatAnchorId = anchor.uuid

  root.updateWorldMatrix(true, true)

  return root
}
