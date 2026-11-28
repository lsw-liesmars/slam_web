import { useLayoutEffect, useRef, useState } from 'react'

type MapOverlay = { left: number; top: number; width: number; height: number; layer: number }

export const overlayInset = 8
let nextOverlayLayer = 1
let nextWindowOffset = 0

export function useMapWindow() {
  const dock = useRef<HTMLDivElement>(null)
  const [host] = useState(() => {
    const element = document.createElement('div')
    element.className = 'map-host'
    return element
  })
  const popup = useRef<Window | null>(null)
  const transferCanvas = useRef<((move: () => void) => void) | null>(null)
  const [inPopup, setInPopup] = useState(false)
  const [overlay, setOverlay] = useState<MapOverlay | null>(null)

  useLayoutEffect(() => {
    dock.current?.append(host)
    const closePopup = () => popup.current?.close()
    window.addEventListener('pagehide', closePopup)
    return () => {
      window.removeEventListener('pagehide', closePopup)
      const openWindow = popup.current
      popup.current = null
      openWindow?.close()
      host.remove()
    }
  }, [host])

  function moveHost(container: HTMLElement) {
    const move = () => container.append(host)
    if (transferCanvas.current) transferCanvas.current(move)
    else move()
  }

  function restore(openWindow: Window) {
    if (popup.current !== openWindow) return
    popup.current = null
    if (dock.current) moveHost(dock.current)
    setInPopup(false)
  }

  function toggle(bounds: DOMRect, title: string) {
    const openWindow = popup.current
    if (openWindow) {
      restore(openWindow)
      openWindow.close()
      return
    }
    if (overlay) {
      setOverlay(null)
      return
    }
    const width = Math.round(Math.min(bounds.width, 760, window.innerWidth - 2 * overlayInset))
    const height = Math.round(Math.min(bounds.height, window.innerHeight * 0.8))
    const popupWidth = Math.min(width, Math.round(window.screen.availWidth * 0.85))
    const popupHeight = Math.min(height, Math.round(window.screen.availHeight * 0.8))
    const offset = overlayInset + (nextWindowOffset++ % 6) * 26
    const left = Math.round(window.screenX + bounds.left + offset)
    const top = Math.round(window.screenY + bounds.top + offset)
    let floatingWindow: Window | null = null
    try {
      floatingWindow = window.open('', '_blank', `popup,width=${popupWidth},height=${popupHeight},left=${left},top=${top}`)
      if (floatingWindow && !floatingWindow.closed) {
        const page = floatingWindow.document
        page.title = title
        page.documentElement.lang = document.documentElement.lang
        page.body.className = 'map-window'
        for (const stylesheet of document.head.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')) {
          const copy = page.importNode(stylesheet, true)
          if (stylesheet instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = stylesheet.href
          page.head.append(copy)
        }
        const opened = floatingWindow
        popup.current = opened
        opened.addEventListener('pagehide', () => restore(opened), { once: true })
        moveHost(page.body)
        setInPopup(true)
        return
      }
    } catch {
      floatingWindow?.close()
    }
    setOverlay({ left: bounds.left + offset, top: bounds.top + offset, width, height, layer: nextOverlayLayer++ })
  }

  function raise() {
    if (!overlay || overlay.layer === nextOverlayLayer - 1) return
    const layer = nextOverlayLayer++
    setOverlay((current) => current && { ...current, layer })
  }

  return { dock, host, overlay, setOverlay, inPopup, toggle, raise, transferCanvas }
}
