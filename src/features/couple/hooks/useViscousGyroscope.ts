import { useEffect, useRef, useSyncExternalStore } from 'react'

export type GyroscopePermissionStatus =
  | 'idle'
  | 'granted'
  | 'denied'
  | 'not_required'
  | 'unsupported'

export interface ViscousTiltSample {
  /** Normalized horizontal gravity component in [-1, 1] (+1 = tilted right). */
  gx: number
  /** Normalized vertical gravity component in [-1, 1] (+1 = tilted down toward user). */
  gy: number
  /** True once at least one real hardware orientation sample has arrived. */
  hasSensor: boolean
}

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>
}

let currentPermissionStatus: GyroscopePermissionStatus = 'idle'
const permissionListeners = new Set<() => void>()

function notifyPermissionListeners() {
  for (const listener of permissionListeners) {
    listener()
  }
}

function subscribePermission(listener: () => void): () => void {
  permissionListeners.add(listener)
  return () => {
    permissionListeners.delete(listener)
  }
}

function getPermissionSnapshot(): GyroscopePermissionStatus {
  return currentPermissionStatus
}

function getServerPermissionSnapshot(): GyroscopePermissionStatus {
  return 'idle'
}

export function requiresExplicitGyroscopePermission(): boolean {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return false
  }
  const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission
  return typeof ctor?.requestPermission === 'function'
}

/**
 * Must be invoked synchronously inside a user-gesture handler (e.g. `onClick` of "Vincular pulsera")
 * so iOS 13+ Safari grants `DeviceOrientationEvent` access without losing user activation.
 * Never throws: degrades silently on denial, non-HTTPS dev origins, or desktop browsers.
 */
export async function requestGyroscopePermissionFromGesture(): Promise<GyroscopePermissionStatus> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    currentPermissionStatus = 'unsupported'
    notifyPermissionListeners()
    return currentPermissionStatus
  }

  const ctor = window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission
  if (typeof ctor?.requestPermission !== 'function') {
    currentPermissionStatus = 'not_required'
    notifyPermissionListeners()
    return currentPermissionStatus
  }

  if (currentPermissionStatus === 'granted') {
    return 'granted'
  }

  try {
    const result = await ctor.requestPermission()
    currentPermissionStatus = result === 'granted' ? 'granted' : 'denied'
  } catch {
    currentPermissionStatus = 'denied'
  }

  notifyPermissionListeners()
  return currentPermissionStatus
}

function getScreenRotationAngle(): number {
  if (typeof window === 'undefined') return 0
  const angle = window.screen?.orientation?.angle
  return typeof angle === 'number' ? angle : 0
}

/**
 * Tracks device tilt (gyroscope / accelerometer fused `deviceorientation`) into a zero-rerender
 * ref for 60fps WebGL shaders, calibrated around the user's initial comfortable hand-holding pitch.
 * Falls back to subtle pointer tilt on fine-pointer desktop devices for interactive preview.
 */
export function useViscousGyroscope(enabled = true) {
  const permissionStatus = useSyncExternalStore(
    subscribePermission,
    getPermissionSnapshot,
    getServerPermissionSnapshot
  )

  const tiltRef = useRef<ViscousTiltSample>({
    gx: 0,
    gy: 0,
    hasSensor: false,
  })

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      tiltRef.current.gx = 0
      tiltRef.current.gy = 0
      return
    }

    let baselineBeta: number | null = null

    const canListenToOrientation =
      'DeviceOrientationEvent' in window &&
      (!requiresExplicitGyroscopePermission() || permissionStatus === 'granted')

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (event.gamma === null || event.beta === null) return

      const rawBeta = event.beta
      const rawGamma = event.gamma

      if (baselineBeta === null) {
        // Anchor neutral pitch to the user's natural hand-held reading angle (clamped 15°..62°)
        baselineBeta = Math.min(62, Math.max(15, rawBeta))
      }

      const deltaBeta = rawBeta - baselineBeta
      const deltaGamma = rawGamma

      const angle = getScreenRotationAngle()
      let screenTiltX = deltaGamma
      let screenTiltY = deltaBeta

      if (angle === 90) {
        screenTiltX = deltaBeta
        screenTiltY = -deltaGamma
      } else if (angle === -90 || angle === 270) {
        screenTiltX = -deltaBeta
        screenTiltY = deltaGamma
      } else if (angle === 180) {
        screenTiltX = -deltaGamma
        screenTiltY = -deltaBeta
      }

      // Smooth hyperbolic saturation around ±30° tilt so holding the phone tilted sustains steady flow
      tiltRef.current.gx = Math.tanh(screenTiltX / 30)
      tiltRef.current.gy = Math.tanh(screenTiltY / 30)
      tiltRef.current.hasSensor = true
    }

    if (canListenToOrientation) {
      window.addEventListener('deviceorientation', handleOrientation, { passive: true })
    }

    const hasFinePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches

    const handlePointerMove = (event: PointerEvent) => {
      if (tiltRef.current.hasSensor) return
      const width = Math.max(1, window.innerWidth)
      const height = Math.max(1, window.innerHeight)
      const nx = (event.clientX / width - 0.5) * 1.5
      const ny = (event.clientY / height - 0.35) * 1.5
      tiltRef.current.gx = Math.tanh(nx)
      tiltRef.current.gy = Math.tanh(ny)
    }

    if (hasFinePointer) {
      window.addEventListener('pointermove', handlePointerMove, { passive: true })
    }

    return () => {
      if (canListenToOrientation) {
        window.removeEventListener('deviceorientation', handleOrientation)
      }
      if (hasFinePointer) {
        window.removeEventListener('pointermove', handlePointerMove)
      }
    }
  }, [enabled, permissionStatus])

  return {
    tiltRef,
    permissionStatus,
  }
}
