import { describe, expect, it } from 'vitest'
import { PANEL_DEFAULT, PANEL_MIN, clampPanel, loadPanelWidth, panelMax, savePanelWidth } from '@/lib/panelWidth'

describe('anchura del panel del agente', () => {
  it('entre el mínimo y lo que deja sitio a la página', () => {
    expect(clampPanel(100, 1920)).toBe(PANEL_MIN)
    expect(clampPanel(700, 1920)).toBe(700)
    expect(clampPanel(5000, 1920)).toBe(panelMax(1920))
    // En una ventana estrecha, al menos el mínimo (el panel tapa la página).
    expect(clampPanel(700, 600)).toBe(PANEL_MIN)
  })

  it('se recuerda, y la de siempre no se guarda', () => {
    localStorage.removeItem('cai-agent-panel-width')
    expect(loadPanelWidth()).toBe(PANEL_DEFAULT)
    savePanelWidth(600)
    expect(loadPanelWidth()).toBe(600)
    savePanelWidth(PANEL_DEFAULT)
    expect(localStorage.getItem('cai-agent-panel-width')).toBeNull()
    localStorage.setItem('cai-agent-panel-width', 'roto')
    expect(loadPanelWidth()).toBe(PANEL_DEFAULT)
    localStorage.removeItem('cai-agent-panel-width')
  })
})
