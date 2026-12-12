import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'framer-motion'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MonthlyCollageItem, MonthlyCollageLockInfo, WeeklyCollageItem } from '../../shared'
import {
  LazUsModeOverlayContent,
  MomentsGalleryView,
  MonthlyYopeWall,
  computeMonthlyWallRevealDelays,
  computeMonthlyYopeSlots,
  computeMonthlyYopeWallSlots,
  extractFeaturedMusicHighlight,
  extractStickerCategories,
  extractWeeklyPhotoEntries,
  formatMonthLabel,
  formatMonthStampParts,
  formatWeekRangeLabel,
  getSignedMediaQueryKey,
  planMonthlyYopeComposition,
  shareOrDownloadCollageImage,
} from '../../src/features/media'

describe('Álbum Semanal y Mensual en vivo sobre la app + Exportación PNG 9:16', () => {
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

  it('renderiza MomentsGalleryView en vivo con Polaroids, sello de fecha y sin textos de respuestas', () => {
    const queryClient = new QueryClient()
    const noop = async () => undefined

    const emptyHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[]}
          isLoading={false}
          onExportWeekly={noop}
          exportingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(emptyHtml).toContain('Nuestros Momentos')
    expect(emptyHtml).toContain('Tu álbum semanal te espera')
    expect(emptyHtml).not.toContain('Periodo del álbum')

    const photoKey = 'couples/c1/photo/polaroid-1.webp'
    queryClient.setQueryData(
      getSignedMediaQueryKey(photoKey),
      'https://acc.r2.cloudflarestorage.com/lazus-media/couples/c1/photo/polaroid-1.webp?sig=ok'
    )

    const weeklyCollage: WeeklyCollageItem = {
      id: '11111111-1111-4111-8111-111111111111',
      couple_id: '22222222-2222-4222-8222-222222222222',
      week_start_date: '2026-11-23',
      week_end_date: '2026-11-29',
      status: 'ready',
      media_key: null,
      highlights: [
        {
          activity_id: '33333333-3333-4333-8333-333333333333',
          logical_date: '2026-11-25',
          prompt: 'Prompt secreto que no debe mostrarse',
          category: 'memories',
          response_type: 'both',
          my_content: 'Texto que no debe aparecer en el álbum',
          my_media_key: photoKey,
          my_name: 'Sofía',
        },
      ],
      activities_count: 4,
      rendered_at: null,
      created_at: '2026-11-26T19:00:00.000Z',
    }

    const liveHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[weeklyCollage]}
          isLoading={false}
          onExportWeekly={noop}
          exportingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )

    expect(liveHtml).toContain('4 recuerdos revelados')
    expect(liveHtml).toContain('SEMANA')
    expect(liveHtml).toContain('polaroid-1.webp')
    expect(liveHtml).toContain('Descargar / Compartir PNG')
    expect(liveHtml).not.toContain('Toca las fotos para descargarlas en PNG con stickers')
    expect(liveHtml).not.toContain('Prompt secreto que no debe mostrarse')
    expect(liveHtml).not.toContain('Texto que no debe aparecer en el álbum')

    // Con más de 3 semanas: difiere el montaje de las antiguas bajo demanda
    const fiveWeeks: WeeklyCollageItem[] = Array.from({ length: 5 }, (_, idx) => ({
      ...weeklyCollage,
      id: `11111111-1111-4111-8111-11111111111${idx}`,
      week_start_date: `2026-11-0${idx + 1}`,
      week_end_date: `2026-11-0${idx + 7}`,
    }))
    const paginatedHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={fiveWeeks}
          isLoading={false}
          onExportWeekly={noop}
          exportingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(paginatedHtml.match(/Descargar \/ Compartir PNG/g)).toHaveLength(3)
    expect(paginatedHtml).toContain('Ver semanas anteriores (2)')
  })

  it('calcula slots tipo Yope para 1 a 12 fotos y extrae música, fotos y categorías de stickers', () => {
    expect(computeMonthlyYopeSlots(0)).toHaveLength(0)
    expect(computeMonthlyYopeSlots(1)).toHaveLength(1)
    expect(computeMonthlyYopeSlots(5)).toHaveLength(5)
    expect(computeMonthlyYopeSlots(9)).toHaveLength(9)
    expect(computeMonthlyYopeSlots(12)).toHaveLength(12)
    expect(computeMonthlyYopeSlots(14)).toHaveLength(14)
    expect(computeMonthlyYopeSlots(18)).toHaveLength(14)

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

    const categories = extractStickerCategories(mockWeekly.highlights)
    expect(categories).toEqual(['memories', 'music'])
  })

  it('renderiza MomentsGalleryView en pestaña Mensual con estado bloqueado y desbloqueado en vivo', () => {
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
          onExportWeekly={noop}
          monthlyCollages={[]}
          currentMonthLock={lockInfo}
          mode="monthly"
          exportingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(lockedHtml).toContain('Mural LazUs')
    expect(lockedHtml).not.toContain('Periodo del álbum')
    expect(lockedHtml).toContain('0/2 fotos')
    expect(lockedHtml).toContain('data-yope-hud="true"')
    expect(lockedHtml).toContain('data-yope-state="in-progress"')
    expect(lockedHtml).not.toContain('Descargar / Compartir PNG 9:16')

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
          onExportWeekly={noop}
          monthlyCollages={[unlockedMonthly]}
          currentMonthLock={{ ...lockInfo, is_unlocked: true, days_remaining: 0 }}
          onExportMonthly={noop}
          initialPeriod="monthly"
          exportingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(unlockedHtml).toContain('14 recuerdos · 8 fotos')
    expect(unlockedHtml).toContain('NOV 2026')
    expect(unlockedHtml).toContain('data-yope-state="unlocked"')
    expect(unlockedHtml).toContain('Descargar / Compartir PNG 9:16')
    expect(unlockedHtml).toContain('Compartir')

    // Con mes actual bloqueado + mes pasado desbloqueado: usa dropdown único en HUD y 1 solo mural
    const combinedHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MomentsGalleryView
          collages={[]}
          isLoading={false}
          onExportWeekly={noop}
          monthlyCollages={[unlockedMonthly]}
          currentMonthLock={lockInfo}
          onExportMonthly={noop}
          initialPeriod="monthly"
          exportingId={null}
          feedbackMessage={null}
          errorMessage={null}
        />
      </QueryClientProvider>
    )
    expect(combinedHtml).toContain('DIC 2026')
    expect(combinedHtml).toContain('aria-haspopup="listbox"')
    expect(combinedHtml).not.toContain('aria-label="Meses del mural"')
    expect(combinedHtml.match(/data-yope-wall="true"/g)).toHaveLength(1)
  })

  it('renderiza MonthlyYopeWall en construcción con <2 fotos, desbloquea desde 2 fotos y muestra grilla 3 cols si supera 14', () => {
    const queryClient = new QueryClient()
    const noop = async () => undefined

    const wallSlots = computeMonthlyYopeWallSlots(14)
    expect(wallSlots).toHaveLength(14)
    expect(wallSlots.every((s) => s.cxPct >= 0 && s.cxPct <= 100)).toBe(true)

    const singlePhoto = [
      { id: 'p1', mediaKey: 'couples/c1/photo/yope-1.webp', dateLabel: '3 dic' },
    ]
    const photos = [
      ...singlePhoto,
      { id: 'p2', mediaKey: 'couples/c1/photo/yope-2.webp', dateLabel: '6 dic' },
    ]

    const inProgressHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MonthlyYopeWall
          monthKey="2026-12"
          monthTitle="Diciembre de 2026"
          stampTop="DIC"
          stampBottom="2026"
          photos={singlePhoto}
          activitiesCount={1}
          photosCount={1}
          isUnlocked={false}
          lockInfo={{
            month_key: '2026-12',
            is_unlocked: false,
            days_remaining: 20,
            unlocks_on: '2026-12-29',
            current_day: 9,
            days_in_month: 31,
          }}
          onExportPng={noop}
          onUploadPhoto={async () => undefined}
        />
      </QueryClientProvider>
    )

    expect(inProgressHtml).toContain('data-yope-state="in-progress"')
    expect(inProgressHtml).toContain('data-yope-hud="true"')
    expect(inProgressHtml).toContain('data-cutout-tile="true"')
    expect(inProgressHtml).toContain('touch-pan-y')
    expect(inProgressHtml).toContain('aria-label="Capturar momento"')
    expect(inProgressHtml).not.toContain('Arrastra las siluetas para moverlas')
    expect(inProgressHtml).not.toContain('Editar mural')
    expect(inProgressHtml).toContain('1/2 fotos')
    expect(inProgressHtml).not.toContain('Póster listo')
    expect(inProgressHtml).not.toContain('Descargar / Compartir PNG 9:16')
    expect(inProgressHtml).not.toContain('data-mural-overflow-grid="true"')

    // Con 2 fotos ya desbloquea Descargar / Compartir PNG 9:16 sin esperar a fin de mes
    const unlockedHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MonthlyYopeWall
          monthKey="2026-12"
          monthTitle="Diciembre de 2026"
          stampTop="DIC"
          stampBottom="2026"
          photos={photos}
          activitiesCount={2}
          photosCount={2}
          isUnlocked={false}
          isFullScreen={true}
          onCloseFullScreen={() => undefined}
          onExportPng={noop}
          onUploadPhoto={async () => undefined}
        />
      </QueryClientProvider>
    )

    expect(unlockedHtml).toContain('data-yope-state="unlocked"')
    expect(unlockedHtml).toContain('data-yope-fullscreen="true"')
    expect(unlockedHtml).toContain('data-cutout-tile="true"')
    expect(unlockedHtml).toContain('DIC 2026')
    expect(unlockedHtml).toContain('aria-label="Capturar momento"')
    expect(unlockedHtml).toContain('aria-label="Salir del modo LazUs"')
    expect(unlockedHtml).toContain('Descargar / Compartir PNG 9:16')
    expect(unlockedHtml).toContain('Compartir')
    expect(unlockedHtml).toContain('aria-label="Reordenar composición del mural"')
    expect(unlockedHtml).not.toContain('1/2 fotos')
    expect(unlockedHtml).not.toContain('Póster listo')

    // Con 17 fotos (> 14): collage procesa solo 14 tiles y debajo aparece la grilla de 3 columnas con las 17 fotos
    const manyPhotos = Array.from({ length: 17 }, (_, idx) => ({
      id: `many-${idx + 1}`,
      mediaKey: `couples/c1/photo/yope-${idx + 1}.webp`,
      dateLabel: `${idx + 1} dic`,
    }))
    const overflowHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MonthlyYopeWall
          monthKey="2026-12"
          monthTitle="Diciembre de 2026"
          stampTop="DIC"
          stampBottom="2026"
          photos={manyPhotos}
          activitiesCount={6}
          photosCount={17}
          isUnlocked={true}
          isFullScreen={true}
          onCloseFullScreen={() => undefined}
          onExportPng={noop}
        />
      </QueryClientProvider>
    )

    expect(overflowHtml.match(/data-cutout-tile="true"/g)).toHaveLength(14)
    expect(overflowHtml).toContain('data-mural-overflow-grid="true"')
    expect(overflowHtml).toContain('grid-cols-3')
    expect(overflowHtml).toContain('Todas las fotos del mes (17)')
    expect(overflowHtml.match(/data-mural-grid-tile="true"/g)).toHaveLength(17)

    const onboardingInProgressHtml = renderToStaticMarkup(
      <LazUsModeOverlayContent
        onClose={() => undefined}
        hasOnboarded={false}
        isUnlockedHint={false}
        onCompleteOnboarding={() => undefined}
      />
    )
    expect(onboardingInProgressHtml).toContain('data-lazus-mode="true"')
    expect(onboardingInProgressHtml).toContain('data-lazus-onboarding="true"')
    expect(onboardingInProgressHtml).toContain('Explora tu mes')
    expect(onboardingInProgressHtml).toContain('Explorar mural')

    const onboardingUnlockedHtml = renderToStaticMarkup(
      <LazUsModeOverlayContent
        onClose={() => undefined}
        hasOnboarded={false}
        isUnlockedHint={true}
        onCompleteOnboarding={() => undefined}
      />
    )
    expect(onboardingUnlockedHtml).toContain('Comparte tu mes')
    expect(onboardingUnlockedHtml).toContain('Ver y compartir')
  })

  it('planMonthlyYopeComposition garantiza tapiz base 100%, Painter Algorithm anti-caras, anclaje de bordes y overrides', () => {
    const items = Array.from({ length: 11 }, (_, i) => ({
      id: `item-${i}`,
      mediaKey: `couples/c1/photo/p-${i}.jpg`,
      hasSilhouette: i >= 2, // 2 paisajes (0, 1) + 9 siluetas
      touchesEdges:
        i === 3
          ? { top: false, right: true, bottom: false, left: false }
          : i === 4
            ? { top: false, right: false, bottom: true, left: false }
            : { top: false, right: false, bottom: false, left: false },
    }))

    const planned = planMonthlyYopeComposition(items, { shuffleSeed: 0, modeOverrides: {} })
    const backdrop = planned.filter((p) => p.layer === 'backdrop')
    const foreground = planned.filter((p) => p.layer === 'foreground')

    // Con 11 fotos: 6 de tapiz base (cubriendo 100%) + 5 siluetas frontales
    expect(backdrop).toHaveLength(6)
    expect(foreground).toHaveLength(5)

    // Los paisajes (sin silueta) siempre van al tapiz base
    expect(backdrop.some((b) => b.id === 'item-0')).toBe(true)
    expect(backdrop.some((b) => b.id === 'item-1')).toBe(true)

    // Painter's Algorithm estricto en la capa frontal: mayor cyPct => mayor zOrder (cero caras tapadas)
    for (let i = 1; i < foreground.length; i++) {
      expect(foreground[i]!.slot.cyPct).toBeGreaterThanOrEqual(foreground[i - 1]!.slot.cyPct)
      expect(foreground[i]!.slot.zOrder).toBeGreaterThan(foreground[i - 1]!.slot.zOrder)
    }

    // Override manual: forzar una silueta frontal a foto completa la mueve a backdrop
    const firstFg = foreground[0]!
    const toggled = planMonthlyYopeComposition(items, {
      shuffleSeed: 0,
      modeOverrides: { [firstFg.mediaKey]: 'full' },
    })
    const toggledEntry = toggled.find((p) => p.mediaKey === firstFg.mediaKey)
    expect(toggledEntry?.renderMode).toBe('full')
    expect(toggledEntry?.layer).toBe('backdrop')

    // Reordenar (shuffleSeed) varía la distribución y cambia de plantilla asimétrica
    const shuffled = planMonthlyYopeComposition(items, { shuffleSeed: 1, modeOverrides: {} })
    expect(shuffled.map((p) => `${p.id}:${p.layer}:${p.slot.cxPct}`)).not.toEqual(
      planned.map((p) => `${p.id}:${p.layer}:${p.slot.cxPct}`)
    )

    // El tapiz base rompe la cuadrícula uniforme: mezcla múltiples tamaños (no todos miden igual)
    const uniqueBackdropSizes = new Set(
      backdrop.map((b) => `${b.slot.widthPct}x${b.slot.maxHeightPct}`)
    )
    expect(uniqueBackdropSizes.size).toBeGreaterThanOrEqual(4)

    // positionOffsets desplaza y acota las siluetas frontales dentro de [4, 96]
    const dragged = planMonthlyYopeComposition(items, {
      shuffleSeed: 0,
      modeOverrides: {},
      positionOffsets: {
        [firstFg.mediaKey]: { dxPct: 12.5, dyPct: -15 },
      },
    })
    const draggedEntry = dragged.find((p) => p.mediaKey === firstFg.mediaKey)
    expect(draggedEntry?.slot.cxPct).toBeCloseTo(
      Math.max(4, Math.min(96, firstFg.slot.cxPct + 12.5)),
      5
    )
    expect(draggedEntry?.slot.cyPct).toBeCloseTo(
      Math.max(4, Math.min(96, firstFg.slot.cyPct - 15)),
      5
    )

    // También aplica positionOffsets con <= 3 fotos (mes en progreso) y reordena zOrder tras arrastrar
    const twoPhotos = [
      { id: 'a', mediaKey: 'couples/c1/photo/a.jpg', hasSilhouette: true },
      { id: 'b', mediaKey: 'couples/c1/photo/b.jpg', hasSilhouette: true },
    ]
    const draggedEarly = planMonthlyYopeComposition(twoPhotos, {
      shuffleSeed: 0,
      modeOverrides: {},
      positionOffsets: {
        'couples/c1/photo/a.jpg': { dxPct: 20, dyPct: 50 }, // baja por debajo de 'b'
      },
    })
    const aAfter = draggedEarly.find((p) => p.id === 'a')!
    const bAfter = draggedEarly.find((p) => p.id === 'b')!
    expect(aAfter.slot.cyPct).toBeGreaterThan(bAfter.slot.cyPct)
    expect(aAfter.slot.zOrder).toBeGreaterThan(bAfter.slot.zOrder)

    // Siluetas cortadas arriba (`top`) o en 3+ bordes van primero al fondo;
    // el resto (perro, manos, retratos) conservan rotación libre para el frente sin quedar bloqueadas por coverage
    const priorityItems = [
      { id: 'bg-landscape', mediaKey: 'k0', hasSilhouette: false },
      { id: 'dense-top', mediaKey: 'k1', hasSilhouette: true, coverage: 0.82, touchesEdges: { top: true, right: false, bottom: true, left: false } },
      { id: 'three-edges', mediaKey: 'k2', hasSilhouette: true, coverage: 0.76, touchesEdges: { top: false, right: true, bottom: true, left: true } },
      { id: 'hands-heart', mediaKey: 'k3', hasSilhouette: true, coverage: 0.34, touchesEdges: { top: false, right: true, bottom: false, left: true } },
      { id: 'puppy', mediaKey: 'k4', hasSilhouette: true, coverage: 0.74, touchesEdges: { top: false, right: false, bottom: true, left: false } },
      { id: 'matcha', mediaKey: 'k5', hasSilhouette: true, coverage: 0.38 },
    ]
    const priorityPlanned = planMonthlyYopeComposition(priorityItems, { shuffleSeed: 0, modeOverrides: {} })
    expect(priorityPlanned.find((p) => p.id === 'dense-top')?.layer).toBe('backdrop')
    expect(priorityPlanned.find((p) => p.id === 'three-edges')?.layer).toBe('backdrop')
    expect(priorityPlanned.find((p) => p.id === 'puppy')?.layer).toBe('foreground')
  })

  it('muestra estado de error interactivo con botón de reintento cuando falla la firma o descarga de fotos del mural', () => {
    const queryClient = new QueryClient()
    const failedPhotos = [
      { id: 'err-1', mediaKey: 'couples/c1/photo/fail-1.webp', dateLabel: '10 dic' },
      { id: 'err-2', mediaKey: 'couples/c1/photo/fail-2.webp', dateLabel: '11 dic' },
      { id: 'err-3', mediaKey: 'couples/c1/photo/fail-3.webp', dateLabel: '12 dic' },
      { id: 'err-4', mediaKey: 'couples/c1/photo/fail-4.webp', dateLabel: '13 dic' },
    ]

    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MonthlyYopeWall
          monthKey="2026-12"
          monthTitle="Diciembre de 2026"
          stampTop="DIC"
          stampBottom="2026"
          photos={failedPhotos}
          activitiesCount={2}
          photosCount={4}
          isUnlocked={true}
          isFullScreen={true}
          initialFailedMediaKeys={[
            'couples/c1/photo/fail-1.webp',
            'couples/c1/photo/fail-4.webp',
          ]}
        />
      </QueryClientProvider>
    )

    expect(html).toContain('data-cutout-mode="error"')
    expect(html).toContain('data-mural-photo-error="true"')
    expect(html).toContain('data-mural-photo-retry="true"')
    expect(html).toContain('Reintentar')
    expect(html).toContain('aria-label="Reintentar cargar foto 10 dic"')
    expect(html).toContain('aria-label="Reintentar cargar foto 13 dic"')
    // Las tarjetas en error deben quedar habilitadas para que el usuario pueda tocar y reintentar
    expect(html).not.toMatch(/disabled=""[^>]*aria-label="Reintentar cargar foto/)
  })

  it('calcula delays crecientes foto por foto (tapiz abajo->arriba, siluetas arriba->abajo) y respeta reveal gate + reducedMotion', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: `stagger-${i}`,
      mediaKey: `couples/c1/photo/stagger-${i}.webp`,
      hasSilhouette: i >= 2,
    }))

    const placements = planMonthlyYopeComposition(items, { shuffleSeed: 0, modeOverrides: {} })
    const delays = computeMonthlyWallRevealDelays(placements)

    const backdrops = placements
      .filter((p) => p.renderMode === 'full')
      .sort((a, b) => b.slot.cyPct - a.slot.cyPct)
    const foregrounds = placements
      .filter((p) => p.renderMode !== 'full')
      .sort((a, b) => a.slot.cyPct - b.slot.cyPct)

    expect(backdrops.length).toBeGreaterThan(1)
    expect(foregrounds.length).toBeGreaterThan(1)

    // Tapiz: delays estrictamente crecientes de abajo hacia arriba (cyPct descendente), empezando en 0
    expect(delays.get(backdrops[0]!.id)).toBe(0)
    for (let i = 1; i < backdrops.length; i++) {
      expect(delays.get(backdrops[i]!.id)!).toBeGreaterThan(delays.get(backdrops[i - 1]!.id)!)
    }

    const maxBackdropDelay = delays.get(backdrops[backdrops.length - 1]!.id)!

    // Siluetas: arrancan después del último tapiz y crecen de arriba hacia abajo (cyPct ascendente)
    expect(delays.get(foregrounds[0]!.id)!).toBeGreaterThan(maxBackdropDelay)
    for (let i = 1; i < foregrounds.length; i++) {
      expect(delays.get(foregrounds[i]!.id)!).toBeGreaterThan(delays.get(foregrounds[i - 1]!.id)!)
    }

    // Reveal gate interno arranca en false al montar (neutraliza AnimatePresence initial={false})
    const queryClient = new QueryClient()
    const wallPhotos = items.slice(0, 6).map((item, idx) => ({
      id: item.id,
      mediaKey: item.mediaKey,
      dateLabel: `${idx + 1} dic`,
    }))

    const normalHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MonthlyYopeWall
          monthKey="2026-12"
          monthTitle="Diciembre de 2026"
          stampTop="DIC"
          stampBottom="2026"
          photos={wallPhotos}
          activitiesCount={3}
          photosCount={6}
          isUnlocked={true}
          isFullScreen={true}
          revealReady={true}
        />
      </QueryClientProvider>
    )
    expect(normalHtml).toContain('data-yope-reveal-ready="false"')
    expect(normalHtml).toContain('data-cutout-delay="0.00"')

    // Con prefers-reduced-motion activo, aparece inmediatamente (revealReady efectivo = true desde primer render)
    const reducedHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="always">
          <MonthlyYopeWall
            monthKey="2026-12"
            monthTitle="Diciembre de 2026"
            stampTop="DIC"
            stampBottom="2026"
            photos={wallPhotos}
            activitiesCount={3}
            photosCount={6}
            isUnlocked={true}
            isFullScreen={true}
            revealReady={false}
          />
        </MotionConfig>
      </QueryClientProvider>
    )
    expect(reducedHtml).toContain('data-yope-reveal-ready="true"')
    // En fase de carga, cada slot muestra su placeholder visible (sin spinner único "Cargando recuerdos...")
    expect(reducedHtml).toContain('data-cutout-placeholder="true"')
    expect(reducedHtml).toContain('data-cutout-phase="loading"')
    expect(reducedHtml).not.toContain('Cargando recuerdos...')

    // En fase preview progresiva (foto original descargada antes de terminar ONNX), se pinta la imagen inmediatamente
    const previewHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="always">
          <MonthlyYopeWall
            monthKey="2026-12"
            monthTitle="Diciembre de 2026"
            stampTop="DIC"
            stampBottom="2026"
            photos={wallPhotos}
            activitiesCount={3}
            photosCount={6}
            isUnlocked={true}
            isFullScreen={true}
            initialPreviewMediaKeys={[wallPhotos[0]!.mediaKey, wallPhotos[4]!.mediaKey]}
          />
        </MotionConfig>
      </QueryClientProvider>
    )
    expect(previewHtml).toContain('data-cutout-phase="preview"')
    expect(previewHtml).toContain(`blob:preview-${wallPhotos[0]!.mediaKey}`)
    expect(previewHtml).toContain(`blob:preview-${wallPhotos[4]!.mediaKey}`)
    // Las fotos aún descargando conservan su placeholder en su slot
    expect(previewHtml).toContain('data-cutout-placeholder="true"')
  })
})
