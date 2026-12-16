/**
 * Presupuesto adaptativo y ordenamiento prioritario para el recorte de siluetas del Mural.
 *
 * - En dispositivos rápidos (ej. iPhone 16e, donde el Worker tarda ~1.5-2.5s por foto):
 *   procesa primero las fotos frontales y luego el resto en segundo plano sin limitar.
 * - En dispositivos lentos (si una inferencia supera 8s en Worker o con hardware muy acotado):
 *   cubre hasta 8 siluetas automáticas (un bloque completo del mural) y difiere el resto
 *   a foto completa sin persistir falsos paisajes en Dexie (recortables bajo demanda al tocar).
 */

export const SLOW_DEVICE_INFERENCE_MS = 8_000
export const SLOW_DEVICE_MAX_AUTO_SILHOUETTES = 8

let sessionSlowDeviceDetected = false

export interface HardwareProfileLike {
  deviceMemory?: number
  hardwareConcurrency?: number
}

export function detectLowEndCutoutHardware(nav?: HardwareProfileLike): boolean {
  const target: HardwareProfileLike | undefined =
    nav ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & HardwareProfileLike)
      : undefined)
  if (!target) return false
  return (
    typeof target.deviceMemory === 'number' &&
    target.deviceMemory <= 4 &&
    typeof target.hardwareConcurrency === 'number' &&
    target.hardwareConcurrency <= 4
  )
}

export function isSlowCutoutDeviceDetected(): boolean {
  return sessionSlowDeviceDetected || detectLowEndCutoutHardware()
}

/**
 * Registra la duración real de una inferencia ONNX a nivel de sesión (compartida entre
 * bloque `live`, bloques `baked` y prewarm) para activar el presupuesto adaptativo en iOS
 * donde `navigator.deviceMemory` no existe.
 */
export function recordCutoutInferenceDuration(
  durationMs?: number,
  slowThresholdMs: number = SLOW_DEVICE_INFERENCE_MS
): boolean {
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= slowThresholdMs) {
    sessionSlowDeviceDetected = true
  }
  return sessionSlowDeviceDetected
}

export function resetSlowCutoutDeviceDetection(): void {
  sessionSlowDeviceDetected = false
}

export interface CutoutSessionBudgetOptions {
  slowThresholdMs?: number
  maxAutoSilhouettes?: number
  hardware?: HardwareProfileLike
}

export interface CutoutSessionBudget {
  isSlowDevice(): boolean
  shouldDeferAutoCutout(): boolean
  recordInference(durationMs?: number): void
  getAutoComputedCount(): number
}

export function createCutoutSessionBudget(
  options: CutoutSessionBudgetOptions = {}
): CutoutSessionBudget {
  const slowThresholdMs = options.slowThresholdMs ?? SLOW_DEVICE_INFERENCE_MS
  const maxAutoSilhouettes = options.maxAutoSilhouettes ?? SLOW_DEVICE_MAX_AUTO_SILHOUETTES
  const lowEndHardware = detectLowEndCutoutHardware(options.hardware)
  let localSlowDetected = false
  let autoComputedCount = 0

  return {
    isSlowDevice(): boolean {
      return localSlowDetected || sessionSlowDeviceDetected || lowEndHardware
    },
    shouldDeferAutoCutout(): boolean {
      if (!this.isSlowDevice()) return false
      return autoComputedCount >= maxAutoSilhouettes
    },
    recordInference(durationMs?: number): void {
      autoComputedCount += 1
      if (typeof durationMs === 'number' && Number.isFinite(durationMs)) {
        if (durationMs >= slowThresholdMs) {
          localSlowDetected = true
        }
        if (durationMs >= SLOW_DEVICE_INFERENCE_MS) {
          sessionSlowDeviceDetected = true
        }
      }
    },
    getAutoComputedCount(): number {
      return autoComputedCount
    },
  }
}

/**
 * Reordena las claves pendientes de un mes para procesar primero las fotos que ocuparán
 * slots frontales (`foreground`) y después las del tapiz base (`backdrop`).
 * Refleja los umbrales de `planMonthlyYopeComposition` en `yope-layout.ts`.
 */
export function prioritizeMuralCutoutKeys(mediaKeys: readonly string[]): string[] {
  const count = mediaKeys.length
  if (count <= 3) return [...mediaKeys]

  const targetBackdropCount = count <= 5 ? 2 : count <= 10 ? 4 : 6
  if (targetBackdropCount >= count) return [...mediaKeys]

  const foregroundCandidates = mediaKeys.slice(targetBackdropCount)
  const backdropCandidates = mediaKeys.slice(0, targetBackdropCount)
  return [...foregroundCandidates, ...backdropCandidates]
}
