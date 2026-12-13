import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ActivitiesApiError } from '../../src/features/activities/api/activities.api'
import { SealedEnvelopeCard } from '../../src/features/activities/components/SealedEnvelopeCard'
import { TodayActivityCard } from '../../src/features/activities/components/TodayActivityCard'
import { shouldRetryTodayActivityQuery } from '../../src/features/activities/hooks/useTodayActivity'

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
    expect(html).toContain('data-seal-ready="true"')
    expect(html).not.toContain('role="status"')
  })

  it('5. Oculta el sello en reposo (opacity-0) mientras la gota WebGL está aterrizando y desactiva vibración', () => {
    const htmlWaiting = renderToStaticMarkup(
      <SealedEnvelopeCard mode="waiting" partnerName="Sofía" isSealVisible={false} />
    )
    expect(htmlWaiting).toContain('opacity-0')
    expect(htmlWaiting).toContain('data-seal-ready="false"')

    const htmlReadyHidden = renderToStaticMarkup(
      <SealedEnvelopeCard mode="ready_to_open" partnerName="Sofía" isSealVisible={false} />
    )
    expect(htmlReadyHidden).toContain('data-seal-ready="false"')
  })
})

describe('TodayActivityCard & useTodayActivity - Resiliencia ante fallos', () => {
  it('1. shouldRetryTodayActivityQuery reintenta errores de red/5xx hasta 2 veces y nunca reintenta 400/401/403', () => {
    expect(shouldRetryTodayActivityQuery(0, new ActivitiesApiError('Auth', 401))).toBe(false)
    expect(shouldRetryTodayActivityQuery(0, new ActivitiesApiError('Sin pareja', 403))).toBe(false)
    expect(shouldRetryTodayActivityQuery(0, new ActivitiesApiError('Inválido', 400))).toBe(false)

    expect(shouldRetryTodayActivityQuery(0, new ActivitiesApiError('Error interno', 500))).toBe(
      true
    )
    expect(shouldRetryTodayActivityQuery(1, new Error('Failed to fetch'))).toBe(true)
    expect(shouldRetryTodayActivityQuery(2, new Error('Failed to fetch'))).toBe(false)
  })

  it('2. TodayActivityCard muestra el botón Reintentar cuando no hay actividad disponible', () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <TodayActivityCard />
      </QueryClientProvider>
    )

    expect(html).toContain('No pudimos cargar el reto de hoy')
    expect(html).toContain('Reintentar')
  })
})
