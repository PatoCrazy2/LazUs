import { MotionConfig } from 'framer-motion'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { DrawingPayload, SubmissionItem } from '../../shared'
import { DrawingReplayViewer } from '../../src/features/activities/components/DrawingReplayViewer'
import { RevealedSubmissionsPair } from '../../src/features/activities/components/RevealedSubmissionsPair'

const SAMPLE_DRAWING: DrawingPayload = {
  type: 'drawing',
  aspect_ratio: 1,
  strokes: [
    {
      tool: 'pen',
      color: '#1D0E1B',
      size: 0.026,
      points: [
        [0.2, 0.3],
        [0.5, 0.6],
        [0.8, 0.3],
      ],
    },
  ],
}

describe('DrawingReplayViewer & RevealedSubmissionsPair (SSR y reduced-motion)', () => {
  it('renderiza DrawingReplayViewer con botón Ver proceso por defecto y oculta animación bajo reducedMotion', () => {
    const normalHtml = renderToStaticMarkup(
      <DrawingReplayViewer payload={SAMPLE_DRAWING} label="Tú" />
    )
    expect(normalHtml).toContain('data-drawing-viewer="true"')
    expect(normalHtml).toContain('data-drawing-reduced="false"')
    expect(normalHtml).toContain('aria-label="Dibujo de Tú"')
    expect(normalHtml).toContain('Ver proceso')

    const reducedHtml = renderToStaticMarkup(
      <MotionConfig reducedMotion="always">
        <DrawingReplayViewer payload={SAMPLE_DRAWING} label="Alex" autoReplay />
      </MotionConfig>
    )
    expect(reducedHtml).toContain('data-drawing-reduced="true"')
    expect(reducedHtml).toContain('data-drawing-replaying="false"')
    expect(reducedHtml).not.toContain('Ver proceso')
  })

  it('RevealedSubmissionsPair muestra los dos dibujos lado a lado (grid-cols-2) con botón único', () => {
    const mySub: SubmissionItem = {
      content: 'Corazón rápido',
      media_key: null,
      payload: SAMPLE_DRAWING,
      completed_at: '2026-12-10T10:00:00Z',
    }
    const partnerSub: SubmissionItem = {
      content: null,
      media_key: null,
      payload: SAMPLE_DRAWING,
      completed_at: '2026-12-10T10:05:00Z',
    }

    const html = renderToStaticMarkup(
      <RevealedSubmissionsPair
        responseType="drawing"
        mySubmission={mySub}
        partnerSubmission={partnerSub}
        partnerName="Sofía"
        autoReplayDrawing
      />
    )

    expect(html).toContain('grid-cols-2')
    expect(html).toContain('Sofía')
    expect(html).toContain('Tú')
    expect(html).toContain('Corazón rápido')
    const replayButtons = html.match(/Ver proceso/g) ?? []
    expect(replayButtons).toHaveLength(1)
  })
})
