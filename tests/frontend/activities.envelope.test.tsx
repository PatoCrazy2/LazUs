import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SealedEnvelopeCard } from '../../src/features/activities/components/SealedEnvelopeCard'

describe('SealedEnvelopeCard - Sobre Liquid Glass & Sello de Corazón', () => {
  it('1. En modo waiting muestra el sobre sellado con LiquidChromeHeartBubble sin botón de apertura', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard mode="waiting" partnerName="Sofía" isSealVisible />
    )

    expect(html).toContain('data-testid="sealed-envelope"')
    expect(html).toContain('data-testid="liquid-chrome-heart-bubble"')
    expect(html).toContain('Tu respuesta está sellada')
    expect(html).toContain('Sofía')
    expect(html).not.toContain('Tocar el sello para abrir el sobre')
  })

  it('2. En modo ready_to_open expone el sello como botón accesible para abrir el sobre', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard
        mode="ready_to_open"
        partnerName="Sofía"
        isSealVisible
        onOpen={() => undefined}
      />
    )

    expect(html).toContain('data-testid="sealed-envelope"')
    expect(html).toContain('data-testid="liquid-chrome-heart-bubble"')
    expect(html).toContain('Tocar el sello para abrir el sobre y revelar respuestas')
    expect(html).toContain('Toca el sello de corazón para abrir el sobre')
  })

  it('3. Oculta el sello en reposo (opacity-0) mientras la burbuja WebGL está aterrizando', () => {
    const html = renderToStaticMarkup(
      <SealedEnvelopeCard mode="waiting" partnerName="Sofía" isSealVisible={false} />
    )

    expect(html).toContain('opacity-0')
  })
})
