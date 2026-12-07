import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MonthlyCollageItem, MonthlyCollageLockInfo, WeeklyCollageItem } from '../../shared'
import {
  MomentsGalleryView,
  computeMonthlyYopeSlots,
  extractFeaturedMusicHighlight,
  extractWeeklyPhotoEntries,
  formatMonthLabel,
  formatMonthStampParts,
  formatWeekRangeLabel,
  getSignedMediaQueryKey,
  shareOrDownloadCollageImage,
} from '../../src/features/media'

describe('Fase 5: Collage Semanal 9:16 ("Nuestros Momentos") y Web Share API', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('formatea correctamente el rango semanal YYYY-MM-DD', () => {
    const label = formatWeekRangeLabel('2026-11-23', '2026-11-29')
    expect(label).toContain('23')
    expect(label).toContain('29')
  })

  it('usa Web Share API Level 2 (navigator.share con files) cuando el dispositivo lo soporta', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined)
    const canShareMock = vi.fn().mockReturnValue(true)
    vi.stubGlobal('navigator', {
      share: shareMock,
      canShare: canShareMock,
    })

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
    const result = await shareOrDownloadCollageImage({
      blob,
      filename: 'lazus-semana-2026-11-23.png',
    })

    expect(result).toBe('shared')
    expect(canShareMock).toHaveBeenCalledTimes(1)
    expect(shareMock).toHaveBeenCalledTimes(1)
  })

  it('maneja AbortError silenciosamente cuando el usuario cierra el menú de compartir', async () => {
    const abortErr = new Error('User cancelled')
    abortErr.name = 'AbortError'
    vi.stubGlobal('navigator', {
      canShare: vi.fn().mockReturnValue(true),
      share: vi.fn().mockRejectedValue(abortErr),
    })

    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
    const result = await shareOrDownloadCollageImage({
      blob,
      filename: 'lazus-semana-2026-11-23.png',
    })

    expect(result).toBe('cancelled')
  })

  it('renderiza MomentsGalleryView en estado vacío, ready y rendered con botón de compartir', () => {
    const queryClient = new QueryClient()
    const noop = async () => undefined

    const emptyHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[]}
          isLoading={false}
          isRendering={false}
          onGenerate={noop}
          onShare={noop}
          sharingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(emptyHtml).toContain('Nuestros Momentos')
    expect(emptyHtml).toContain('Tu álbum semanal te espera')

    const readyCollage: WeeklyCollageItem = {
      id: '11111111-1111-4111-8111-111111111111',
      couple_id: '22222222-2222-4222-8222-222222222222',
      week_start_date: '2026-11-23',
      week_end_date: '2026-11-29',
      status: 'ready',
      media_key: null,
      highlights: [],
      activities_count: 4,
      rendered_at: null,
      created_at: '2026-11-26T19:00:00.000Z',
    }

    const readyHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[readyCollage]}
          isLoading={false}
          isRendering={false}
          onGenerate={noop}
          onShare={noop}
          sharingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(readyHtml).toContain('Listo para crear')
    expect(readyHtml).toContain('Generar collage 9:16')
    expect(readyHtml).toContain('4 recuerdos revelados')

    const renderedKey = 'couples/c1/collage/week-1.png'
    queryClient.setQueryData(
      getSignedMediaQueryKey(renderedKey),
      'https://acc.r2.cloudflarestorage.com/lazus-media/couples/c1/collage/week-1.png?sig=ok'
    )

    const renderedHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[
            {
              ...readyCollage,
              status: 'rendered',
              media_key: renderedKey,
              rendered_at: '2026-11-26T19:10:00.000Z',
            },
          ]}
          isLoading={false}
          isRendering={false}
          onGenerate={noop}
          onShare={noop}
          sharingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(renderedHtml).toContain('Guardado')
    expect(renderedHtml).toContain('Compartir / Guardar')
    expect(renderedHtml).toContain('week-1.png')
  })

  it('calcula slots tipo Yope para 1 a 12 fotos y extrae música/fotos semanales', () => {
    expect(computeMonthlyYopeSlots(0)).toHaveLength(0)
    expect(computeMonthlyYopeSlots(1)).toHaveLength(1)
    expect(computeMonthlyYopeSlots(5)).toHaveLength(5)
    expect(computeMonthlyYopeSlots(9)).toHaveLength(9)
    expect(computeMonthlyYopeSlots(12)).toHaveLength(12)
    expect(computeMonthlyYopeSlots(18)).toHaveLength(12)

    expect(formatMonthLabel('2026-12')).toContain('2026')
    const stamp = formatMonthStampParts('2026-12')
    expect(stamp.year).toBe('2026')
    expect(stamp.monthShort.length).toBeGreaterThanOrEqual(3)

    const mockWeekly: WeeklyCollageItem = {
      id: '11111111-1111-4111-8111-111111111111',
      couple_id: '22222222-2222-4222-8222-222222222222',
      week_start_date: '2026-12-01',
      week_end_date: '2026-12-07',
      status: 'ready',
      media_key: null,
      activities_count: 2,
      rendered_at: null,
      created_at: '2026-12-06T12:00:00.000Z',
      highlights: [
        {
          activity_id: '33333333-3333-4333-8333-333333333333',
          logical_date: '2026-12-03',
          prompt: 'Foto del día',
          category: 'memories',
          response_type: 'both',
          my_media_key: 'couples/c1/photo/a.webp',
          partner_media_key: 'couples/c1/photo/b.webp',
          my_name: 'Ana',
          partner_name: 'Luis',
        },
        {
          activity_id: '44444444-4444-4444-8444-444444444444',
          logical_date: '2026-12-04',
          prompt: 'Canción de hoy',
          category: 'music',
          response_type: 'music',
          my_music_track: {
            title: 'Golden Hour',
            artist: 'JVKE',
            artwork_url: 'https://example.com/art.jpg',
          },
          my_name: 'Ana',
        },
      ],
    }

    const photos = extractWeeklyPhotoEntries(mockWeekly)
    expect(photos).toHaveLength(2)
    expect(photos[0]!.ownerName).toBe('Ana')

    const music = extractFeaturedMusicHighlight(mockWeekly.highlights)
    expect(music?.track.title).toBe('Golden Hour')
    expect(music?.ownerName).toBe('Ana')
  })

  it('renderiza MomentsGalleryView en pestaña Mensual con estado bloqueado y desbloqueado', () => {
    const queryClient = new QueryClient()
    const noop = async () => undefined

    const lockInfo: MonthlyCollageLockInfo = {
      month_key: '2026-12',
      is_unlocked: false,
      days_remaining: 23,
      unlocks_on: '2026-12-29',
      current_day: 6,
      days_in_month: 31,
    }

    const lockedHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[]}
          isLoading={false}
          isRendering={false}
          onGenerate={noop}
          onShare={noop}
          monthlyCollages={[]}
          currentMonthLock={lockInfo}
          initialPeriod="monthly"
          sharingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(lockedHtml).toContain('Disponible en 23 días, al cierre del mes')
    expect(lockedHtml).toContain('Día 6 de 31')

    const unlockedMonthly: MonthlyCollageItem = {
      id: '55555555-5555-4555-8555-555555555555',
      couple_id: '22222222-2222-4222-8222-222222222222',
      month_key: '2026-11',
      month_start_date: '2026-11-01',
      month_end_date: '2026-11-30',
      status: 'ready',
      media_key: null,
      highlights: [],
      photos: [],
      activities_count: 14,
      photos_count: 8,
      top_categories: [{ category: 'romance', count: 5 }],
      is_unlocked: true,
      rendered_at: null,
      created_at: '2026-11-30T18:00:00.000Z',
    }

    const unlockedHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[]}
          isLoading={false}
          isRendering={false}
          onGenerate={noop}
          onShare={noop}
          monthlyCollages={[unlockedMonthly]}
          currentMonthLock={{ ...lockInfo, is_unlocked: true, days_remaining: 0 }}
          onGenerateMonthly={noop}
          onShareMonthly={noop}
          initialPeriod="monthly"
          sharingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(unlockedHtml).toContain('Desbloqueado')
    expect(unlockedHtml).toContain('Generar álbum mensual 9:16')
    expect(unlockedHtml).toContain('14 recuerdos · 8 fotos')
  })
})
