import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SealedEnvelopeCard } from '../../src/features/activities/components/SealedEnvelopeCard'

describe('SealedEnvelopeCard - Sobre Liquid Glass & Sello de Corazón', () => {
  it('1. En espera muestra solo el sobre con sello, sin textos, prompt ni fondo propio', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard mode="waiting" partnerName="Sofía" isSealVisible />
    )

    expect(html).toContain('data-testid="sealed-envelope"')
    expect(html).toContain('data-testid="liquid-chrome-heart-bubble"')
    expect(html).not.toContain('Tu respuesta está sellada')
    expect(html).not.toContain('Esperando a')
    expect(html).not.toContain('bg-white')
    expect(html).not.toContain('bg-gradient')
    expect(html).not.toContain('backdrop-blur')
  })

  it('2. En espera el sello avisa por accesibilidad que aún no se puede abrir y no muestra la píldora', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard mode="waiting" partnerName="Sofía" isSealVisible />
    )

    expect(html).toContain('El sobre se abrirá cuando Sofía conteste')
    expect(html).not.toContain('Se abrirá cuando Sofía conteste</div>')
    expect(html).not.toContain('role="status"')
  })

  it('3. Al tocar el sello en espera aparece la píldora temporal con el nombre de la pareja', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard mode="waiting" partnerName="Sofía" isSealVisible lockedHintVisible />
    )

    expect(html).toContain('role="status"')
    expect(html).toContain('Se abrirá cuando Sofía conteste')
  })

  it('4. Con ambas respuestas el sello es el botón que abre el sobre y no muestra la píldora', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard
        mode="ready_to_open"
        partnerName="Sofía"
        isSealVisible
        lockedHintVisible
        onOpen={() => undefined}
      />
    )

    expect(html).toContain('Tocar el sello para abrir el sobre y revelar respuestas')
    expect(html).not.toContain('role="status"')
  })

  it('5. Oculta el sello en reposo (opacity-0) mientras la gota WebGL está aterrizando', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard mode="waiting" partnerName="Sofía" isSealVisible={false} />
    )

    expect(html).toContain('opacity-0')
  })
})
