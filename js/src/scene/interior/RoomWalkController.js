import * as THREE from 'three'

export class RoomWalkController {
  constructor(camera, element, canMove = () => true) {
    this.camera = camera
    this.element = element
    this.canMove = canMove

    this.enabled = false
    this.dragging = false

    this.keys = new Set()

    this.yaw = 0
    this.pitch = 0

    this.speed = 1.45
    this.sensitivity = 0.003

    this.eyeHeight = 1.55

    this.lastX = 0
    this.lastY = 0

    this.euler = new THREE.Euler(0, 0, 0, 'YXZ')

    this.onKeyDown = event => {
      if (!this.enabled) return

      if (
        event.target?.closest?.(
          'input, textarea, select, [contenteditable]'
        )
      ) return

      if (
        ['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(event.code)
      ) {
        this.keys.add(event.code)
        event.preventDefault()
      }
    }

    this.onKeyUp = event => {
      this.keys.delete(event.code)
    }

    this.onPointerDown = event => {
      if (!this.enabled || event.button !== 0) return

      this.dragging = true

      this.lastX = event.clientX
      this.lastY = event.clientY

      this.element.setPointerCapture?.(event.pointerId)
    }

    this.onPointerMove = event => {
      if (!this.enabled || !this.dragging) return

      const dx = event.clientX - this.lastX
      const dy = event.clientY - this.lastY

      this.lastX = event.clientX
      this.lastY = event.clientY

      this.yaw -= dx * this.sensitivity

      this.pitch = THREE.MathUtils.clamp(
        this.pitch - dy * this.sensitivity,
        -1.15,
        1.15
      )

      this.updateRotation()
    }

    this.onPointerUp = () => {
      this.dragging = false
    }

    this.onBlur = () => {
      this.keys.clear()
      this.dragging = false
    }

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)

    element.addEventListener('pointerdown', this.onPointerDown)
    element.addEventListener('pointermove', this.onPointerMove)
    element.addEventListener('pointerup', this.onPointerUp)
    element.addEventListener('pointercancel', this.onPointerUp)
  }

  enter(position, target) {
    this.enabled = true
    this.keys.clear()

    this.camera.position.copy(position)
    this.camera.lookAt(target)

    this.euler.setFromQuaternion(
      this.camera.quaternion,
      'YXZ'
    )

    this.yaw = this.euler.y
    this.pitch = this.euler.x

    this.updateRotation()
  }

  exit() {
    this.enabled = false
    this.dragging = false
    this.keys.clear()
  }

  updateRotation() {
    this.euler.set(
      this.pitch,
      this.yaw,
      0,
      'YXZ'
    )

    this.camera.quaternion.setFromEuler(this.euler)
  }

  update(delta) {
    if (!this.enabled) return

    const forward = new THREE.Vector3(
      -Math.sin(this.yaw),
      0,
      -Math.cos(this.yaw)
    )

    const right = new THREE.Vector3(
      Math.cos(this.yaw),
      0,
      -Math.sin(this.yaw)
    )

    const movement = new THREE.Vector3()

    if (this.keys.has('KeyW')) movement.add(forward)
    if (this.keys.has('KeyS')) movement.sub(forward)
    if (this.keys.has('KeyD')) movement.add(right)
    if (this.keys.has('KeyA')) movement.sub(right)

    if (movement.lengthSq() < 0.0001) return

    movement.normalize().multiplyScalar(
      this.speed * Math.min(delta, 0.05)
    )

    const next = this.camera.position
      .clone()
      .add(movement)

    if (this.canMove(next)) {
      this.camera.position.copy(next)
    }
  }

  dispose() {
    this.exit()

    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)

    this.element.removeEventListener(
      'pointerdown',
      this.onPointerDown
    )

    this.element.removeEventListener(
      'pointermove',
      this.onPointerMove
    )

    this.element.removeEventListener(
      'pointerup',
      this.onPointerUp
    )

    this.element.removeEventListener(
      'pointercancel',
      this.onPointerUp
    )
  }
}
