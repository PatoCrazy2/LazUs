import { MotionConfig } from 'framer-motion'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  TabCascadeContainer,
  TabCascadeItem,
  getTabCascadeConfig,
  getTabOrderIndex,
  resolveTabDirection,
} from '../../src/components/layout'

describe('TabCascade — Cascada direccional tipo iOS y accesibilidad', () => {
  it('getTabOrderIndex mantiene el orden físico Hoy (0) < Momentos (1) < Nosotros (2)', () => {
    expect(getTabOrderIndex('today')).toBe(0)
    expect(getTabOrderIndex('moments')).toBe(1)
    expect(getTabOrderIndex('us')).toBe(2)
  })

  it('resolveTabDirection calcula 0 en apertura/mismo tab, 1 hacia la derecha y -1 hacia la izquierda', () => {
    expect(resolveTabDirection(null, 'today')).toBe(0)
    expect(resolveTabDirection('moments', 'moments')).toBe(0)
    expect(resolveTabDirection('today', 'moments')).toBe(1)
    expect(resolveTabDirection('today', 'us')).toBe(1)
    expect(resolveTabDirection('us', 'moments')).toBe(-1)
    expect(resolveTabDirection('moments', 'today')).toBe(-1)
  })

  it('getTabCascadeConfig configura perfil unlock, switch direccional (inercia del indicador) y reduced', () => {
    const unlock = getTabCascadeConfig(0, false)
    expect(unlock.mode).toBe('unlock')
    expect(unlock.initialX).toBe(0)
    expect(unlock.initialY).toBe(-16)
    expect(unlock.initialScale).toBe(0.95)
    expect(unlock.staggerChildren).toBeGreaterThan(0)

    const rightSwitch = getTabCascadeConfig(1, false)
    expect(rightSwitch.mode).toBe('switch')
    expect(rightSwitch.initialX).toBe(-16)
    expect(rightSwitch.initialY).toBe(-6)
    expect(rightSwitch.initialScale).toBe(0.97)

    const leftSwitch = getTabCascadeConfig(-1, false)
    expect(leftSwitch.mode).toBe('switch')
    expect(leftSwitch.initialX).toBe(16)

    const reduced = getTabCascadeConfig(1, true)
    expect(reduced.mode).toBe('reduced')
    expect(reduced.initialX).toBe(0)
    expect(reduced.initialY).toBe(0)
    expect(reduced.initialScale).toBe(1)
    expect(reduced.staggerChildren).toBe(0)
  })

  it('renderiza TabCascadeContainer y TabCascadeItem con atributos de modo, dirección y preserveBackdrop', () => {
    const html = renderToStaticMarkup(
      <TabCascadeContainer
        tab="moments"
        isActiveOverride
        directionOverride={1}
        transitionSeqOverride={2}
      >
        <TabCascadeItem>
          <header>Cabecera</header>
        </TabCascadeItem>
        <TabCascadeItem preserveBackdrop>
          <div>Calendario</div>
        </TabCascadeItem>
      </TabCascadeContainer>
    )

    expect(html).toContain('data-tab-cascade="moments"')
    expect(html).toContain('data-tab-cascade-mode="switch"')
    expect(html).toContain('data-tab-cascade-direction="1"')
    expect(html).toContain('data-tab-cascade-item="true"')
    expect(html).toContain('data-tab-cascade-preserve-backdrop="true"')
    expect(html).toContain('Cabecera')
    expect(html).toContain('Calendario')
  })

  it('respeta MotionConfig reducedMotion="always" y mantiene el fallback sin contenedor', () => {
    const reducedHtml = renderToStaticMarkup(
      <MotionConfig reducedMotion="always">
        <TabCascadeContainer tab="today" isActiveOverride directionOverride={-1}>
          <TabCascadeItem>
            <span>Contenido</span>
          </TabCascadeItem>
        </TabCascadeContainer>
      </MotionConfig>
    )

    expect(reducedHtml).toContain('data-tab-cascade-mode="reduced"')
    expect(reducedHtml).toContain('Contenido')

    const standaloneHtml = renderToStaticMarkup(
      <TabCascadeItem className="solo">
        <span>Aislado</span>
      </TabCascadeItem>
    )
    expect(standaloneHtml).toContain('class="solo"')
    expect(standaloneHtml).toContain('Aislado')
    expect(standaloneHtml).not.toContain('data-tab-cascade-item')
  })
})
