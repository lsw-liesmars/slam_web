import { useState, type CSSProperties } from 'react'

export type WindowBounds = Pick<DOMRect, 'width' | 'height' | 'left' | 'top'>
export type MapOverlay = WindowBounds & { layer: number }

const overlayInset = 8
let nextOverlayLayer = 1
let nextWindowOffset = 0

export function createMapOverlay(bounds: Pick<WindowBounds, 'left' | 'width' | 'height'>): MapOverlay {
  const viewportWidth = document.documentElement.clientWidth
  const viewportHeight = window.innerHeight
  const width = Math.round(Math.min(bounds.width, 760, viewportWidth - 2 * overlayInset))
  const height = Math.round(Math.min(bounds.height, viewportHeight * 0.8))
  const topInset = Math.max(overlayInset, Math.min(44, Math.round(viewportHeight * 0.1)))
  const slot = nextWindowOffset++ % 6
  const verticalStep = Math.min(26, Math.max(0, viewportHeight - height - topInset - overlayInset) / 5)
  const left = bounds.left + overlayInset + slot * 26
  const top = topInset + Math.round(slot * verticalStep)
  return { left, top, width, height, layer: nextOverlayLayer++ }
}

export function useMapWindow(initialOverlay: MapOverlay | null = null) {
  const [overlay, setOverlay] = useState(initialOverlay)

  function toggle(bounds: DOMRect) {
    setOverlay(overlay ? null : createMapOverlay(bounds))
  }

  function raise() {
    if (!overlay || overlay.layer === nextOverlayLayer - 1) return
    const layer = nextOverlayLayer++
    setOverlay((current) => current && { ...current, layer })
  }

  function move(start: WindowBounds, dx: number, dy: number) {
    const left = Math.max(overlayInset, Math.min(document.documentElement.clientWidth - start.width - overlayInset, start.left + dx))
    const top = Math.max(overlayInset, Math.min(window.innerHeight - start.height - overlayInset, start.top + dy))
    setOverlay((current) => current && { ...current, left, top })
  }

  function resize(start: WindowBounds, dx: number, dy: number) {
    const maxWidth = document.documentElement.clientWidth - start.left - overlayInset
    const maxHeight = window.innerHeight - start.top - overlayInset
    const width = Math.min(maxWidth, Math.max(260, start.width + dx))
    const height = Math.min(maxHeight, Math.max(220, start.height + dy))
    setOverlay((current) => current && { ...current, width, height })
  }

  const style = overlay ? {
    '--floating-left': `${overlay.left}px`,
    '--floating-top': `${overlay.top}px`,
    '--floating-width': `${overlay.width}px`,
    '--floating-height': `${overlay.height}px`,
    '--floating-layer': overlay.layer,
  } as CSSProperties : undefined

  return { overlay, style, toggle, raise, move, resize }
}
