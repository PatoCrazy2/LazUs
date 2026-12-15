import 'fake-indexeddb/auto'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'framer-motion'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MonthlyCollageItem, MonthlyCollageLockInfo, WeeklyCollageItem } from '../../shared'
import { clearLocalSessionData, db } from '../../src/db'
import {
  LazUsModeOverlayContent,
  MAX_PHOTOS_PER_MURAL_BLOCK,
  MomentsGalleryView,
  MonthlyYopeWall,
  PORTRAIT_BACKDROP_FOCAL_Y,
  YOPE_SCALE_PRESETS,
  buildMuralPrefsKey,
  computeAdaptiveDensityScale,
  computeBalancedModeToggle,
  computeCoverSourceRect,
  computeForegroundCollisionStats,
  computeMonthlyWallRevealDelays,
  computeMonthlyYopeSlots,
  computeMonthlyYopeWallSlots,
  extractFeaturedMusicHighlight,
  extractStickerCategories,
  extractWeeklyPhotoEntries,
  fitSlotDimensionsToAspectRatio,
  FOREGROUND_SAFE_TOP_MARGIN_PCT,
  formatMonthLabel,
  formatMonthStampParts,
  formatWeekRangeLabel,
  getNextScalePreset,
  getSignedMediaQueryKey,
  muralPrefsStore,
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

  it('renderiza MonthlyYopeWall en construcción con <2 fotos, desbloquea desde 2 fotos y apila bloques continuos cuando supera 10 fotos', () => {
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

    // Con 17 fotos (> 10): mural continuo en 2 bloques (Bloque 0 vivo con 7 fotos + Bloque 1 horneado con 10 fotos), sin grilla cuadrada pasiva
    const manyPhotos = Array.from({ length: 17 }, (_, idx) => ({
      id: `many-${17 - idx}`,
      mediaKey: `couples/c1/photo/yope-${17 - idx}.webp`,
      dateLabel: `${17 - idx} dic`,
      logicalDate: `2026-12-${String(17 - idx).padStart(2, '0')}`,
    }))
    const continuousHtml = renderToStaticMarkup(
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
          initialBakedBlockUrls={{ 'block-0': 'blob:baked-block-0' }}
        />
      </QueryClientProvider>
    )

    expect(continuousHtml).not.toContain('data-mural-overflow-grid="true"')
    expect(continuousHtml).not.toContain('grid-cols-3')
    expect(continuousHtml).toContain('data-mural-blocks-count="2"')
    expect(continuousHtml).toContain('data-mural-block-state="live"')
    expect(continuousHtml).toContain('data-mural-block-state="baked"')
    expect(continuousHtml).toContain('data-mural-block-divider="true"')
    expect(continuousHtml).toContain('1 – 10 Dic')
    expect(continuousHtml.match(/data-cutout-tile="true"/g)).toHaveLength(7)
    expect(continuousHtml).toContain('data-mural-baked-image="true"')
    expect(continuousHtml).toContain('blob:baked-block-0')
    expect(continuousHtml).toContain('data-mural-block-edit-btn="true"')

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

  it('Fase 2: escala adaptativa 1/√N, ranking por qualityScore y relajación anti-colisión protegiendo rostros (8–10 fotos)', () => {
    expect(MAX_PHOTOS_PER_MURAL_BLOCK).toBe(10)
    expect(computeAdaptiveDensityScale(5)).toBe(1)
    expect(computeAdaptiveDensityScale(6)).toBeLessThan(1)
    expect(computeAdaptiveDensityScale(8)).toBeLessThan(computeAdaptiveDensityScale(6))
    expect(computeAdaptiveDensityScale(10)).toBeLessThan(computeAdaptiveDensityScale(8))

    // Comparar tamaño promedio de siluetas entre N=5 y N=10
    const makeBatch = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `b-${n}-${i}`,
        mediaKey: `couples/c1/photo/b-${n}-${i}.webp`,
        hasSilhouette: i >= 2,
        qualityScore: i >= 2 ? Number((0.6 + (i / Math.max(1, n)) * 0.35).toFixed(2)) : 0,
        aspectRatio: i % 3 === 0 ? 0.68 : i % 3 === 1 ? 0.85 : 1.05,
        touchesEdges:
          i === n - 1
            ? { top: false, right: false, bottom: true, left: false }
            : i === n - 2
              ? { top: false, right: true, bottom: false, left: false }
              : { top: false, right: false, bottom: false, left: false },
      }))

    const plan5 = planMonthlyYopeComposition(makeBatch(5))
    const plan10 = planMonthlyYopeComposition(makeBatch(10))

    const avgWidth5 =
      plan5.filter((p) => p.layer === 'foreground').reduce((acc, p) => acc + p.slot.widthPct, 0) /
      plan5.filter((p) => p.layer === 'foreground').length
    const avgWidth10 =
      plan10.filter((p) => p.layer === 'foreground').reduce((acc, p) => acc + p.slot.widthPct, 0) /
      plan10.filter((p) => p.layer === 'foreground').length
    expect(avgWidth10).toBeLessThan(avgWidth5)

    // Con 8–10 fotos: 4 backdrop compactas (30%–52% de ancho) + 4–6 foreground sin oclusión de rostros
    for (const total of [8, 9, 10]) {
      for (const seed of [0, 1, 2]) {
        const planned = planMonthlyYopeComposition(makeBatch(total), {
          shuffleSeed: seed,
          modeOverrides: {},
        })
        const backdrops = planned.filter((p) => p.layer === 'backdrop')
        const foregrounds = planned.filter((p) => p.layer === 'foreground')

        expect(backdrops).toHaveLength(4)
        expect(foregrounds).toHaveLength(total - 4)
        expect(
          backdrops.every((b) => b.slot.widthPct >= 30 && b.slot.widthPct <= 52)
        ).toBe(true)

        const stats = computeForegroundCollisionStats(planned)
        expect(stats.hasUpperThirdOcclusion).toBe(false)
        expect(stats.maxPairwiseOverlapRatio).toBeLessThanOrEqual(0.22)
      }
    }

    // Ranking por qualityScore: siluetas 0-borde con mayor qualityScore ganan foreground frente a cortadas o baja calidad
    const rankedInputs = [
      { id: 'land-1', mediaKey: 'r-land', hasSilhouette: false, qualityScore: 0 },
      {
        id: 'cut-top',
        mediaKey: 'r-top',
        hasSilhouette: true,
        qualityScore: 0.9,
        touchesEdges: { top: true, right: false, bottom: false, left: false },
      },
      {
        id: 'low-q',
        mediaKey: 'r-low',
        hasSilhouette: true,
        qualityScore: 0.35,
        touchesEdges: { top: false, right: false, bottom: false, left: false },
      },
      {
        id: 'two-edge',
        mediaKey: 'r-two',
        hasSilhouette: true,
        qualityScore: 0.85,
        touchesEdges: { top: false, right: true, bottom: true, left: false },
      },
      { id: 'clean-1', mediaKey: 'r-clean-1', hasSilhouette: true, qualityScore: 0.96 },
      { id: 'clean-2', mediaKey: 'r-clean-2', hasSilhouette: true, qualityScore: 0.91 },
      { id: 'clean-3', mediaKey: 'r-clean-3', hasSilhouette: true, qualityScore: 0.88 },
      { id: 'clean-4', mediaKey: 'r-clean-4', hasSilhouette: true, qualityScore: 0.84 },
    ]
    const rankedPlan = planMonthlyYopeComposition(rankedInputs)
    expect(rankedPlan.find((p) => p.id === 'land-1')?.layer).toBe('backdrop')
    expect(rankedPlan.find((p) => p.id === 'cut-top')?.layer).toBe('backdrop')
    expect(rankedPlan.find((p) => p.id === 'two-edge')?.layer).toBe('backdrop')
    expect(rankedPlan.find((p) => p.id === 'low-q')?.layer).toBe('backdrop')
    expect(rankedPlan.find((p) => p.id === 'clean-1')?.layer).toBe('foreground')
    expect(rankedPlan.find((p) => p.id === 'clean-2')?.layer).toBe('foreground')
    expect(rankedPlan.find((p) => p.id === 'clean-3')?.layer).toBe('foreground')
    expect(rankedPlan.find((p) => p.id === 'clean-4')?.layer).toBe('foreground')

    // Ajuste de hitbox a aspectRatio real elimina alas transparentes
    const tallFitted = fitSlotDimensionsToAspectRatio(44, 34, 0.5)
    expect(tallFitted.widthPct).toBeLessThan(35)
    expect(tallFitted.maxHeightPct).toBeCloseTo(34, 1)

    const wideFitted = fitSlotDimensionsToAspectRatio(44, 34, 1.8)
    expect(wideFitted.widthPct).toBeCloseTo(44, 1)
    expect(wideFitted.maxHeightPct).toBeLessThan(20)
  })

  it('Fase 2: encuadre superior en backdrop (Canvas focalY=0.24 y DOM object-[50%_22%])', () => {
    // Retrato vertical (900x1600) en slot panorámico (600x400): aplica focalY=0.24 para no cortar cabezas
    const portraitRect = computeCoverSourceRect(900, 1600, 600, 400)
    expect(portraitRect.effectiveFocalY).toBe(PORTRAIT_BACKDROP_FOCAL_Y)
    expect(portraitRect.sy).toBeCloseTo((1600 - portraitRect.sh) * PORTRAIT_BACKDROP_FOCAL_Y, 2)
    expect(portraitRect.sy).toBeLessThan((1600 - portraitRect.sh) * 0.5)

    // Foto horizontal (1600x900) en slot panorámico (600x400): recorte horizontal centrado
    const landscapeRect = computeCoverSourceRect(1600, 900, 600, 400)
    expect(landscapeRect.sy).toBe(0)
    expect(landscapeRect.sx).toBeGreaterThan(0)

    // En DOM: slots backdrop más anchos que altos (ej. 4 fotos donde los 2 backdrop miden 110%x58%) usan object-[50%_22%]
    const queryClient = new QueryClient()
    const fourPhotos = Array.from({ length: 4 }, (_, i) => ({
      id: `fp-${i}`,
      mediaKey: `couples/c1/photo/fp-${i}.webp`,
      dateLabel: `${i + 1} dic`,
    }))
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="always">
          <MonthlyYopeWall
            monthKey="2026-12"
            monthTitle="Diciembre de 2026"
            stampTop="DIC"
            stampBottom="2026"
            photos={fourPhotos}
            activitiesCount={2}
            photosCount={4}
            isUnlocked={true}
            isFullScreen={true}
            initialPreviewMediaKeys={fourPhotos.map((p) => p.mediaKey)}
          />
        </MotionConfig>
      </QueryClientProvider>
    )
    expect(html).toContain('data-backdrop-focal="upper"')
    expect(html).toContain('object-[50%_22%]')
  })

  it('Fase 2: swap inteligente de equilibrio, zOrderOverrides y scaleOverrides (S / M / L)', () => {
    const items = [
      { id: 'bg-land', mediaKey: 'k-land', hasSilhouette: false, qualityScore: 0 },
      { id: 'bg-sil-low', mediaKey: 'k-bg-low', hasSilhouette: true, qualityScore: 0.48 },
      { id: 'bg-sil-best', mediaKey: 'k-bg-best', hasSilhouette: true, qualityScore: 0.89 },
      {
        id: 'fg-cut',
        mediaKey: 'k-fg-cut',
        hasSilhouette: true,
        qualityScore: 0.72,
        touchesEdges: { top: false, right: true, bottom: true, left: false },
      },
      { id: 'fg-hero-1', mediaKey: 'k-fg-1', hasSilhouette: true, qualityScore: 0.95 },
      { id: 'fg-hero-2', mediaKey: 'k-fg-2', hasSilhouette: true, qualityScore: 0.92 },
    ]
    const initial = planMonthlyYopeComposition(items, { shuffleSeed: 0, modeOverrides: {} })
    expect(initial.filter((p) => p.layer === 'backdrop')).toHaveLength(4)
    expect(initial.filter((p) => p.layer === 'foreground')).toHaveLength(2)

    // 1. Bajar una silueta frontal a 'full' promueve automáticamente la mejor silueta guardada en backdrop
    const firstFg = initial.find((p) => p.layer === 'foreground')!
    const demoteSwap = computeBalancedModeToggle({
      items,
      currentPlacements: initial,
      currentOverrides: {},
      targetMediaKey: firstFg.mediaKey,
      currentMode: 'silhouette',
    })
    expect(demoteSwap.modeOverrides[firstFg.mediaKey]).toBe('full')
    expect(demoteSwap.promotedMediaKey).toBe('k-bg-best')
    expect(demoteSwap.modeOverrides['k-bg-best']).toBe('silhouette')

    // 2. Subir una foto del fondo a 'silhouette' baja al fondo la silueta frontal más cortada/menor calidad
    const promoteSwap = computeBalancedModeToggle({
      items,
      currentPlacements: initial,
      currentOverrides: {},
      targetMediaKey: 'k-bg-best',
      currentMode: 'full',
    })
    expect(promoteSwap.modeOverrides['k-bg-best']).toBe('silhouette')
    expect(promoteSwap.demotedMediaKey).toBeTruthy()
    expect(promoteSwap.modeOverrides[promoteSwap.demotedMediaKey!]).toBe('full')

    // 3. zOrderOverrides mantiene elevada la silueta arrastrada incluso al subirla (menor cyPct)
    const fgA = initial.filter((p) => p.layer === 'foreground')[0]!
    const fgB = initial.filter((p) => p.layer === 'foreground')[1]!
    const elevatedPlan = planMonthlyYopeComposition(items, {
      shuffleSeed: 0,
      modeOverrides: {},
      positionOffsets: {
        [fgA.mediaKey]: { dxPct: 0, dyPct: -35 },
      },
      zOrderOverrides: {
        [fgA.mediaKey]: 1,
      },
    })
    const elevatedA = elevatedPlan.find((p) => p.mediaKey === fgA.mediaKey)!
    const elevatedB = elevatedPlan.find((p) => p.mediaKey === fgB.mediaKey)!
    expect(elevatedA.slot.cyPct).toBeLessThan(elevatedB.slot.cyPct)
    expect(elevatedA.slot.zOrder).toBeGreaterThan(elevatedB.slot.zOrder)

    // 4. scaleOverrides escala la silueta según S / M / L manteniendo ciclo determinista
    expect(getNextScalePreset(YOPE_SCALE_PRESETS.M)).toEqual({
      preset: 'L',
      value: YOPE_SCALE_PRESETS.L,
    })
    expect(getNextScalePreset(YOPE_SCALE_PRESETS.L)).toEqual({
      preset: 'S',
      value: YOPE_SCALE_PRESETS.S,
    })

    const scaledPlan = planMonthlyYopeComposition(items, {
      shuffleSeed: 0,
      modeOverrides: {},
      scaleOverrides: {
        [fgA.mediaKey]: YOPE_SCALE_PRESETS.L,
        [fgB.mediaKey]: YOPE_SCALE_PRESETS.S,
      },
    })
    const scaledA = scaledPlan.find((p) => p.mediaKey === fgA.mediaKey)!
    const scaledB = scaledPlan.find((p) => p.mediaKey === fgB.mediaKey)!
    expect(scaledA.slot.widthPct).toBeGreaterThan(fgA.slot.widthPct)
    expect(scaledB.slot.widthPct).toBeLessThan(fgB.slot.widthPct)
  })

  it('Fase 2: muralPrefsStore persiste desplazamientos, toggles, zOrder, escala y shuffleSeed en Dexie tras recargar', async () => {
    await clearLocalSessionData()
    muralPrefsStore.clearMemoryCache()

    const prefsPayload = {
      shuffleSeed: 3,
      modeOverrides: { 'couples/c1/photo/a.webp': 'full' as const },
      positionOffsets: { 'couples/c1/photo/b.webp': { dxPct: 8.5, dyPct: -6.25 } },
      zOrderOverrides: { 'couples/c1/photo/b.webp': 2 },
      scaleOverrides: { 'couples/c1/photo/b.webp': YOPE_SCALE_PRESETS.L },
    }

    muralPrefsStore.savePrefsDebounced('2026-12', prefsPayload, {
      blockId: 'block-0',
      delayMs: 20,
    })

    // Disponible síncronamente en caché antes del debounce
    expect(muralPrefsStore.getCachedPrefs('2026-12', 'block-0')).toEqual(prefsPayload)

    // Volcado inmediato a Dexie (como en unmount / visibilitychange)
    await muralPrefsStore.flushPendingSaves('2026-12', 'block-0')

    const storedRecord = await db.mural_wall_prefs.get(buildMuralPrefsKey('2026-12', 'block-0'))
    expect(storedRecord?.shuffleSeed).toBe(3)
    expect(storedRecord?.modeOverrides).toEqual(prefsPayload.modeOverrides)
    expect(storedRecord?.positionOffsets).toEqual(prefsPayload.positionOffsets)
    expect(storedRecord?.zOrderOverrides).toEqual(prefsPayload.zOrderOverrides)
    expect(storedRecord?.scaleOverrides).toEqual(prefsPayload.scaleOverrides)

    // Simular recarga completa de la app borrando únicamente la caché en memoria
    muralPrefsStore.clearMemoryCache()
    expect(muralPrefsStore.getCachedPrefs('2026-12', 'block-0')).toBeUndefined()

    const reloaded = await muralPrefsStore.loadPrefs('2026-12', 'block-0')
    expect(reloaded).toEqual(prefsPayload)

    // Restablecer a valores vacíos elimina el registro de Dexie
    await muralPrefsStore.savePrefs(
      '2026-12',
      { shuffleSeed: 0, modeOverrides: {} },
      'block-0'
    )
    expect(await db.mural_wall_prefs.get(buildMuralPrefsKey('2026-12', 'block-0'))).toBeUndefined()
    await clearLocalSessionData()
    muralPrefsStore.clearMemoryCache()
  })

  it('Fase 2.5: retícula backdrop sin rectángulos flotantes centrales y margen superior >= 7% anti-corte de cabezas', () => {
    // 1. Retícula backdrop de 5 a 10 piezas: ninguna pieza queda flotando en el centro (cx=50 / anchor=center)
    for (const totalBackdrop of [4, 5, 6, 7, 8, 9, 10]) {
      const items = Array.from({ length: totalBackdrop }, (_, i) => ({
        id: `bg-${totalBackdrop}-${i}`,
        mediaKey: `couples/c1/photo/bg-${totalBackdrop}-${i}.webp`,
        hasSilhouette: false,
      }))

      for (const seed of [0, 1, 2, 3]) {
        const planned = planMonthlyYopeComposition(items, {
          shuffleSeed: seed,
          modeOverrides: {},
        })
        const backdrops = planned.filter((p) => p.layer === 'backdrop')
        expect(backdrops).toHaveLength(totalBackdrop)
        for (const b of backdrops) {
          expect(b.slot.anchor).not.toBe('center')
          expect(Math.abs(b.slot.cxPct - 50)).toBeGreaterThanOrEqual(20)
          if (totalBackdrop >= 5) {
            expect(b.slot.widthPct).toBeLessThanOrEqual(52)
          }
        }
      }
    }

    // 2. Siluetas frontales libres siempre respetan margen superior seguro (cy - h/2 >= 7%)
    for (const total of [1, 2, 3, 4, 5, 6, 8, 10]) {
      const items = Array.from({ length: total }, (_, i) => ({
        id: `fg-${total}-${i}`,
        mediaKey: `couples/c1/photo/fg-${total}-${i}.webp`,
        hasSilhouette: true,
        qualityScore: 0.9,
        aspectRatio: i % 2 === 0 ? 0.72 : 1.0,
        touchesEdges: { top: false, right: false, bottom: false, left: false },
      }))

      for (const seed of [0, 1, 2]) {
        const planned = planMonthlyYopeComposition(items, {
          shuffleSeed: seed,
          modeOverrides: {},
        })
        const foregrounds = planned.filter((p) => p.layer === 'foreground')
        for (const fg of foregrounds) {
          const topEdgePct = fg.slot.cyPct - fg.slot.maxHeightPct / 2
          expect(topEdgePct).toBeGreaterThanOrEqual(FOREGROUND_SAFE_TOP_MARGIN_PCT - 0.05)
        }
      }
    }

    // 3. Silueta con touchesEdges.top === true: relegada al backdrop por defecto, o anclada arriba si queda en foreground
    const topCutItems = [
      {
        id: 'top-cut',
        mediaKey: 'couples/c1/photo/top-cut.webp',
        hasSilhouette: true,
        qualityScore: 0.92,
        touchesEdges: { top: true, right: false, bottom: false, left: false },
      },
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `clean-${i}`,
        mediaKey: `couples/c1/photo/clean-${i}.webp`,
        hasSilhouette: true,
        qualityScore: 0.85,
        touchesEdges: { top: false, right: false, bottom: false, left: false },
      })),
    ]
    const defaultPlan = planMonthlyYopeComposition(topCutItems)
    expect(defaultPlan.find((p) => p.id === 'top-cut')?.layer).toBe('backdrop')

    const forcedTopFg = planMonthlyYopeComposition(topCutItems, {
      shuffleSeed: 0,
      modeOverrides: { 'couples/c1/photo/top-cut.webp': 'silhouette' },
    })
    const topPlacement = forcedTopFg.find((p) => p.id === 'top-cut')
    expect(topPlacement?.layer).toBe('foreground')
    expect(topPlacement?.slot.anchor).toBe('top-center')
    expect(topPlacement!.slot.cyPct - topPlacement!.slot.maxHeightPct / 2).toBeLessThanOrEqual(0.5)
  })

  it('Fase 3: meses con 30+ fotos renderizan mural continuo con virtualización O(1) (máx. 3 bloques activos), bloques WebP planos y edición puntual', () => {
    const queryClient = new QueryClient()
    const thirtyTwoPhotos = Array.from({ length: 32 }, (_, idx) => {
      const chrono = 32 - idx
      const day = Math.min(31, Math.ceil(chrono / 2))
      return {
        id: `m32-${chrono}`,
        mediaKey: `couples/c1/photo/m32-${chrono}.webp`,
        dateLabel: `${day} dic`,
        logicalDate: `2026-12-${String(day).padStart(2, '0')}`,
      }
    })

    // 1. Al inicio del mural (bloque 0 visible): Bloque 0 vivo, Bloque 1 horneado, Bloques 2 y 3 en placeholder
    const topViewportHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="always">
          <MonthlyYopeWall
            monthKey="2026-12"
            monthTitle="Diciembre de 2026"
            stampTop="DIC"
            stampBottom="2026"
            photos={thirtyTwoPhotos}
            activitiesCount={12}
            photosCount={32}
            isUnlocked={true}
            isFullScreen={true}
            initialActiveBlockIndex={0}
            initialBakedBlockUrls={{
              'block-2': 'blob:baked-block-2',
              'block-1': 'blob:baked-block-1',
              'block-0': 'blob:baked-block-0',
            }}
          />
        </MotionConfig>
      </QueryClientProvider>
    )

    expect(topViewportHtml).not.toContain('data-mural-overflow-grid="true"')
    expect(topViewportHtml).toContain('data-mural-blocks-count="4"')
    expect(topViewportHtml).toContain('data-mural-active-blocks="2"')
    expect(topViewportHtml.match(/data-mural-block-state="live"/g)).toHaveLength(1)
    expect(topViewportHtml.match(/data-mural-block-state="baked"/g)).toHaveLength(1)
    expect(topViewportHtml.match(/data-mural-block-state="placeholder"/g)).toHaveLength(2)
    expect(topViewportHtml.match(/data-mural-block-divider="true"/g)).toHaveLength(3)
    // Solo bloque 0 (2 fotos más recientes) monta tiles individuales; bloque 1 monta 1 sola imagen WebP plana
    expect(topViewportHtml.match(/data-cutout-tile="true"/g)).toHaveLength(2)
    expect(topViewportHtml.match(/data-mural-baked-image="true"/g)).toHaveLength(1)
    expect(topViewportHtml).toContain('blob:baked-block-2')
    // Bloques 2 y 3 fuera de ventana no montan sus ObjectURLs
    expect(topViewportHtml).not.toContain('blob:baked-block-1')
    expect(topViewportHtml).not.toContain('blob:baked-block-0')

    // 2. Al scrollear al bloque 2 (profundo): ventana activa [1, 2, 3] (máx. 3), Bloque 0 libera sus tiles y pasa a placeholder
    const deepViewportHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="always">
          <MonthlyYopeWall
            monthKey="2026-12"
            monthTitle="Diciembre de 2026"
            stampTop="DIC"
            stampBottom="2026"
            photos={thirtyTwoPhotos}
            activitiesCount={12}
            photosCount={32}
            isUnlocked={true}
            isFullScreen={true}
            initialActiveBlockIndex={2}
            initialBakedBlockUrls={{
              'block-2': 'blob:baked-block-2',
              'block-1': 'blob:baked-block-1',
              'block-0': 'blob:baked-block-0',
            }}
          />
        </MotionConfig>
      </QueryClientProvider>
    )

    expect(deepViewportHtml).toContain('data-mural-active-blocks="3"')
    expect(deepViewportHtml.match(/data-mural-block-state="placeholder"/g)).toHaveLength(1)
    expect(deepViewportHtml.match(/data-mural-block-state="baked"/g)).toHaveLength(3)
    expect(deepViewportHtml.match(/data-mural-baked-image="true"/g)).toHaveLength(3)
    expect(deepViewportHtml).not.toContain('data-cutout-tile="true"')

    // 3. Acción "Editar" sobre un bloque antiguo: descongela solo ese bloque con barra inline ("Listo")
    const editingOldBlockHtml = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <MotionConfig reducedMotion="always">
          <MonthlyYopeWall
            monthKey="2026-12"
            monthTitle="Diciembre de 2026"
            stampTop="DIC"
            stampBottom="2026"
            photos={thirtyTwoPhotos}
            activitiesCount={12}
            photosCount={32}
            isUnlocked={true}
            isFullScreen={true}
            initialActiveBlockIndex={1}
            initialEditingBlockId="block-2"
            initialBakedBlockUrls={{
              'block-1': 'blob:baked-block-1',
              'block-0': 'blob:baked-block-0',
            }}
          />
        </MotionConfig>
      </QueryClientProvider>
    )

    expect(editingOldBlockHtml).toContain('data-mural-active-blocks="3"')
    // Bloque 0 (2 fotos) + bloque antiguo descongelado block-2 (10 fotos) = 12 tiles vivos
    expect(editingOldBlockHtml.match(/data-mural-block-state="live"/g)).toHaveLength(2)
    expect(editingOldBlockHtml.match(/data-mural-block-state="baked"/g)).toHaveLength(1)
    expect(editingOldBlockHtml.match(/data-mural-block-state="placeholder"/g)).toHaveLength(1)
    expect(editingOldBlockHtml.match(/data-cutout-tile="true"/g)).toHaveLength(12)
    expect(editingOldBlockHtml).toContain('data-mural-block-edit-bar="true"')
    expect(editingOldBlockHtml).toContain('data-mural-block-done-btn="true"')
    expect(editingOldBlockHtml).toContain('Listo')
  })
})
