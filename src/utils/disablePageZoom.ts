const zoomKeys = new Set(['+', '=', '-', '_', '0'])

function isZoomWheelEvent(event: WheelEvent) {
  return event.ctrlKey || event.metaKey
}

function isZoomKeyboardEvent(event: KeyboardEvent) {
  if (!event.ctrlKey && !event.metaKey) return false
  return zoomKeys.has(event.key)
}

function isCanvasZoomTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false
  if (!target.closest('.canvas-flow')) return false
  return !target.closest('.vue-flow__node, .nowheel, .vue-flow__controls, .vue-flow__minimap')
}

function preventDefault(event: Event) {
  event.preventDefault()
}

export function disablePageZoom() {
  document.addEventListener(
    'wheel',
    event => {
      if (isZoomWheelEvent(event) && !isCanvasZoomTarget(event.target)) {
        event.preventDefault()
      }
    },
    { passive: false, capture: true },
  )

  document.addEventListener(
    'keydown',
    event => {
      if (isZoomKeyboardEvent(event)) {
        event.preventDefault()
      }
    },
    { capture: true },
  )

  document.addEventListener('gesturestart', preventDefault, { passive: false, capture: true })
  document.addEventListener('gesturechange', preventDefault, { passive: false, capture: true })
  document.addEventListener('gestureend', preventDefault, { passive: false, capture: true })
}
