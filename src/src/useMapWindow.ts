import { useState } from 'react'

type MapOverlay = { left: number; top: number; width: number; height: number; layer: number }

export const overlayInset = 8
let nextOverlayLayer = 1
let nextWindowOffset = 0

export function useMapWindow() {
  const [overlay, setOverlay] = useState<MapOverlay | null>(null)

  function toggle(bounds: DOMRect) {
    if (overlay) {
      setOverlay(null)
      return
    }
    const viewportWidth = document.documentElement.clientWidth
    const viewportHeight = window.innerHeight
    const width = Math.round(Math.min(bounds.width, 760, viewportWidth - 2 * overlayInset))
    const height = Math.round(Math.min(bounds.height, viewportHeight * 0.8))
    const topInset = Math.max(overlayInset, Math.min(44, Math.round(viewportHeight * 0.1)))
    const slot = nextWindowOffset++ % 6
    const verticalStep = Math.min(26, Math.max(0, viewportHeight - height - topInset - overlayInset) / 5)
    const left = bounds.left + overlayInset + slot * 26
    const top = topInset + Math.round(slot * verticalStep)
    setOverlay({ left, top, width, height, layer: nextOverlayLayer++ })
  }

  function raise() {
    if (!overlay || overlay.layer === nextOverlayLayer - 1) return
    const layer = nextOverlayLayer++
    setOverlay((current) => current && { ...current, layer })
  }

  return { overlay, setOverlay, toggle, raise }
}
