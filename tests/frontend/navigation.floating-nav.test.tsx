import { MotionConfig } from 'framer-motion'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  FloatingBottomNav,
  buildPinchedPillPath,
} from '../../src/components/layout/FloatingBottomNav'

describe('FloatingBottomNav — Liquid Glass Navigation Bar', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('renderiza las 3 pestañas, aria-current en la activa y un único indicador continuo en reposo (.glass-chip)', () => {
    const html = renderToStaticMarkup(
      <FloatingBottomNav activeTab="moments" onSelectTab={vi.fn()} />
    )

    expect(html).toContain('aria-label="Navegación principal"')
    expect(html).toContain('Hoy')
    expect(html).toContain('Momentos')
    expect(html).toContain('Nosotros')
    expect(html).toContain('aria-current="page"')

    // Un solo indicador continuo en reposo (esmerilado, sin modo scrubbing)
    const indicatorMatches = html.match(/data-nav-indicator="true"/g) ?? []
    expect(indicatorMatches).toHaveLength(1)
    expect(html).toContain('data-nav-scrubbing="false"')
    expect(html).toContain('data-nav-bar-pop="false"')
    expect(html).toContain('glass-chip')
    expect(html).not.toContain('liquid-nav-lens')
    expect(html).toContain('max-w-[336px]')
    expect(html).toContain('data-nav-icon-active="true"')
    expect(html).toContain('data-nav-icon-active="false"')
  })

  it('respeta MotionConfig reducedMotion="always" manteniendo la barra e iconos estables en SSR', () => {
    const html = renderToStaticMarkup(
      <MotionConfig reducedMotion="always">
        <FloatingBottomNav activeTab="us" onSelectTab={vi.fn()} />
      </MotionConfig>
    )

    expect(html).toContain('aria-current="page"')
    expect(html).toContain('data-nav-icon-active="true"')
    expect(html).toContain('data-nav-indicator="true"')
  })

  it('oculta la barra y desactiva foco cuando isHidden es true', () => {
    const html = renderToStaticMarkup(
      <FloatingBottomNav activeTab="today" onSelectTab={vi.fn()} isHidden />
    )

    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain('translate-y-28')
    expect(html).toContain('pointer-events-none')
    expect(html).toContain('tabindex="-1"')
  })

  it('buildPinchedPillPath genera una cápsula recta cuando pinchDepth es 0', () => {
    const path = buildPinchedPillPath(336, 52, 168, 0, 64, 0)
    expect(path.startsWith('M ')).toBe(true)
    expect(path.endsWith('Z')).toBe(true)
    expect(path).not.toContain('C ')
  })

  it('buildPinchedPillPath deforma simétricamente el borde superior e inferior en centerX cuando pinchDepth > 0', () => {
    const path = buildPinchedPillPath(336, 52, 168, 3.8, 64, 0)
    expect(path.startsWith('M ')).toBe(true)
    expect(path.endsWith('Z')).toBe(true)
    // Debe incluir curvas Bézier cúbicas para la reducción en la línea del selector
    expect(path).toContain('C ')
    // Borde superior reducido a y = 3.80 y borde inferior a y = 52 - 3.80 = 48.20
    expect(path).toContain('168.00 3.80')
    expect(path).toContain('168.00 48.20')
  })

  it('buildPinchedPillPath respeta los límites en los extremos izquierdo y derecho sin invertirse', () => {
    const leftEdge = buildPinchedPillPath(336, 52, 0, 3.8, 64, 0.75)
    const rightEdge = buildPinchedPillPath(336, 52, 336, 3.8, 64, 0.75)

    expect(leftEdge.startsWith('M ')).toBe(true)
    expect(leftEdge.endsWith('Z')).toBe(true)
    expect(rightEdge.startsWith('M ')).toBe(true)
    expect(rightEdge.endsWith('Z')).toBe(true)
    expect(leftEdge).not.toContain('NaN')
    expect(rightEdge).not.toContain('NaN')
  })
})
