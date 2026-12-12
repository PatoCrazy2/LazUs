import { describe, expect, it } from 'vitest'
import {
  DRAWING_MAX_TOTAL_POINTS,
  DrawingPayloadSchema,
  type DrawingStroke,
} from '../../shared'
import {
  DRAWING_REPLAY_MAX_MS,
  DRAWING_REPLAY_MIN_MS,
  buildDrawingPayload,
  computeAdaptiveReplayDurationMs,
  computeDrawingMetrics,
  countTotalDrawingPoints,
  normalizeDrawingPoint,
  simplifyStrokePoints,
  sliceStrokesAtProgress,
} from '../../src/features/activities/utils/drawing-engine'

describe('drawing-engine — Motor vectorial agnóstico y replay', () => {
  it('normalizeDrawingPoint acota coordenadas a [0..1] y redondea a 4 decimales', () => {
    expect(normalizeDrawingPoint(150, 75, 300, 300)).toEqual([0.5, 0.25])
    expect(normalizeDrawingPoint(-20, 450, 300, 300)).toEqual([0, 1])
    expect(normalizeDrawingPoint(100, 100, 300, 300, 0.7254)).toEqual([0.3333, 0.3333, 0.725])
  })

  it('simplifyStrokePoints reduce puntos colineales y preserva extremos', () => {
    const denseLine = Array.from({ length: 60 }, (_, idx) => [idx / 59, 0.5] as [number, number])
    const simplified = simplifyStrokePoints(denseLine)

    expect(simplified.length).toBeLessThan(10)
    expect(simplified[0]).toEqual([0, 0.5])
    expect(simplified[simplified.length - 1]).toEqual([1, 0.5])
  })

  it('buildDrawingPayload rechaza lienzo sin trazos pen y acota dibujos densos al presupuesto global', () => {
    const eraserOnly: DrawingStroke[] = [
      { tool: 'eraser', color: '#1D0E1B', size: 0.026, points: [[0.1, 0.1], [0.5, 0.5]] },
    ]
    expect(buildDrawingPayload(eraserOnly)).toBeNull()

    const denseStrokes: DrawingStroke[] = Array.from({ length: 80 }, (_, sIdx) => ({
      tool: 'pen' as const,
      color: '#FF2E93',
      size: 0.02,
      points: Array.from({ length: 120 }, (__, pIdx) => [
        pIdx / 119,
        ((sIdx % 10) * 0.08 + (pIdx % 2) * 0.03) % 1,
      ]),
    }))

    const payload = buildDrawingPayload(denseStrokes, 1)
    expect(payload).not.toBeNull()
    expect(countTotalDrawingPoints(payload!.strokes)).toBeLessThanOrEqual(DRAWING_MAX_TOTAL_POINTS)
    expect(DrawingPayloadSchema.safeParse(payload).success).toBe(true)
  })

  it('sliceStrokesAtProgress interpola trazos de 0 a 1 por longitud de arco', () => {
    const strokes: DrawingStroke[] = [
      {
        tool: 'pen',
        color: '#1D0E1B',
        size: 0.02,
        points: [
          [0, 0],
          [0.5, 0],
        ],
      },
      {
        tool: 'pen',
        color: '#FF2E93',
        size: 0.02,
        points: [
          [0.5, 0],
          [0.5, 0.5],
        ],
      },
    ]

    const metrics = computeDrawingMetrics(strokes)
    expect(metrics.totalLength).toBeCloseTo(1, 5)

    expect(sliceStrokesAtProgress(strokes, 0, metrics)).toHaveLength(0)

    const mid = sliceStrokesAtProgress(strokes, 0.5, metrics)
    expect(mid).toHaveLength(1)
    expect(mid[0].points[1][0]).toBeCloseTo(0.5, 4)

    const threeQuarters = sliceStrokesAtProgress(strokes, 0.75, metrics)
    expect(threeQuarters).toHaveLength(2)
    expect(threeQuarters[1].points[1][1]).toBeCloseTo(0.25, 4)

    expect(sliceStrokesAtProgress(strokes, 1, metrics)).toHaveLength(2)
  })

  it('computeAdaptiveReplayDurationMs escala entre 2.8s y 5.5s según la complejidad del dibujo', () => {
    const simple: DrawingStroke[] = [
      { tool: 'pen', color: '#1D0E1B', size: 0.02, points: [[0.1, 0.1], [0.4, 0.1]] },
    ]
    const complex: DrawingStroke[] = Array.from({ length: 30 }, (_, idx) => ({
      tool: 'pen' as const,
      color: '#FF2E93',
      size: 0.02,
      points: [
        [0, (idx % 10) * 0.1],
        [1, (idx % 10) * 0.1],
      ],
    }))

    const simpleMs = computeAdaptiveReplayDurationMs(computeDrawingMetrics(simple), simple.length)
    const complexMs = computeAdaptiveReplayDurationMs(
      computeDrawingMetrics(complex),
      complex.length
    )

    expect(simpleMs).toBe(DRAWING_REPLAY_MIN_MS)
    expect(complexMs).toBe(DRAWING_REPLAY_MAX_MS)
    expect(complexMs).toBeGreaterThan(simpleMs)
  })
})
