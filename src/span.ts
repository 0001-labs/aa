import { caretAt } from './placement'
import { offsetIn, pointAt } from './render'

const EDGE = 24
export const OWN = 'button, input, textarea, select, video, audio, .aa-caption, [data-aa-interactive]'

type Point = { node: Node; offset: number }

export const holdingAcross = (host: HTMLElement) => host.hasAttribute('data-aa-across')

export function releaseAcross(host: HTMLElement) {
  if (!holdingAcross(host)) return
  host.removeAttribute('data-aa-across')
  host.removeAttribute('contenteditable')
  for (const block of Array.from(host.children) as HTMLElement[]) if (block.contentEditable === 'inherit') block.contentEditable = 'true'
}

export function selectFromTo(host: HTMLElement, selection: Selection, a: Point, f: Point) {
  selection.setBaseAndExtent(a.node, a.offset, f.node, f.offset)
  if (selection.focusNode === f.node && selection.anchorNode === a.node || !a.node.isConnected || !f.node.isConnected) return
  host.setAttribute('data-aa-across', '')
  host.contentEditable = 'true'
  for (const block of Array.from(host.children) as HTMLElement[]) if (block.contentEditable === 'true') block.contentEditable = 'inherit'
  host.focus({ preventScroll: true })
  selection.setBaseAndExtent(a.node, a.offset, f.node, f.offset)
}
type Place = { block: HTMLElement; offset: number }

export function selectAcrossBlocks(host: HTMLElement, readOnly: () => boolean): () => void {
  const listening = new AbortController(), { signal } = listening
  const document = host.ownerDocument, window = document.defaultView!
  const blocks = () => (Array.from(host.children) as HTMLElement[]).filter(element => element.classList.contains('aa-block'))
  const blockOf = (node: Node | null) => {
    const block = (node?.nodeType === 1 ? node as Element : node?.parentElement)?.closest('.aa-block') as HTMLElement | null
    return block && block.parentElement === host ? block : null
  }
  const placeAt = (x: number, y: number): Place | null => {
    const all = blocks()
    if (!all.length) return null
    const rects = all.map(block => block.getBoundingClientRect())
    let index = rects.findIndex(rect => y < rect.bottom)
    if (index < 0) index = all.length - 1
    if (index > 0 && y < rects[index].top && rects[index].top - y > y - rects[index - 1].bottom) index--
    const block = all[index], rect = rects[index]
    if (y < rect.top) return { block, offset: 0 }
    if (y >= rect.bottom) return { block, offset: sourceLength(block) }
    const point = caretAt(document, Math.min(Math.max(x, rect.left + 1), rect.right - 1), y)
    if (!point || blockOf(point.node) !== block) return { block, offset: x < rect.left + rect.width / 2 ? 0 : sourceLength(block) }
    return { block, offset: offsetIn(block, point.node, point.offset) }
  }
  const sourceLength = (block: HTMLElement) => offsetIn(block, block, block.childNodes.length)
  const placeOf = (node: Node | null, offset: number): Place | null => {
    const block = blockOf(node)
    return block && node ? { block, offset: offsetIn(block, node, offset) } : null
  }

  let setting = false
  const select = (anchor: Place, focus: Place) => {
    const selection = window.getSelection()
    if (!selection || !anchor.block.isConnected || !focus.block.isConnected) return
    const a = pointAt(anchor.block, anchor.offset), f = pointAt(focus.block, focus.offset)
    if (selection.anchorNode === a.node && selection.anchorOffset === a.offset && selection.focusNode === f.node && selection.focusOffset === f.offset) return
    setting = true
    try { selectFromTo(host, selection, a, f) } finally { setting = false }
  }

  let press: { pointer: number; start: Place; words: boolean; anchor: Place | null; focus: Place | null; x: number; y: number } | null = null
  let frame = 0

  const down = (event: PointerEvent) => {
    press = null
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.altKey || event.metaKey || event.ctrlKey || readOnly()) return
    const target = (event.target as Node | null)?.nodeType === 1 ? event.target as Element : null
    const block = blockOf(target), own = target?.closest(OWN)
    if (!block || own && block.contains(own)) return
    const at = placeAt(event.clientX, event.clientY)
    if (!at) return
    if (event.shiftKey) {
      const selection = window.getSelection()
      const anchor = selection?.rangeCount ? placeOf(selection.anchorNode, selection.anchorOffset) : null
      if (!anchor || anchor.block === at.block) return
      event.preventDefault()
      press = { pointer: event.pointerId, start: anchor, words: false, anchor, focus: at, x: event.clientX, y: event.clientY }
      select(anchor, at)
      return
    }
    press = { pointer: event.pointerId, start: at, words: false, anchor: null, focus: null, x: event.clientX, y: event.clientY }
  }

  const follow = () => {
    if (!press?.anchor) return
    const at = placeAt(press.x, press.y)
    if (!at) return
    press.focus = at
    select(press.anchor, at)
  }

  const move = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.pointer) return
    if (!(event.buttons & 1) || host.hasAttribute('data-dragging')) { end(); return }
    press.x = event.clientX; press.y = event.clientY
    if (!press.anchor) {
      const at = placeAt(event.clientX, event.clientY)
      if (!at || at.block === press.start.block) return
      const selection = window.getSelection()
      const begun = press.words && selection?.rangeCount ? placeOf(selection.anchorNode, selection.anchorOffset) : null
      press.anchor = begun?.block === press.start.block ? begun : press.start
    }
    follow()
    scrollNearEdge()
  }

  const mouse = (event: MouseEvent) => { if (press?.anchor && event.buttons & 1) event.preventDefault() }
  const many = (event: MouseEvent) => { if (press && event.detail > 1) press.words = true }
  const selectStart = (event: Event) => { if (press?.anchor) event.preventDefault() }
  const kept = () => { if (!setting && press?.anchor && press.focus) select(press.anchor, press.focus) }

  const scrollNearEdge = () => {
    if (frame || !press?.anchor) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (!press?.anchor || !scrollAtEdge(host, press.y)) return
      follow()
      scrollNearEdge()
    })
  }

  const end = () => {
    press = null
    if (frame) cancelAnimationFrame(frame)
    frame = 0
  }
  const up = (event: PointerEvent) => { if (press && event.pointerId === press.pointer) end() }

  window.addEventListener('pointerdown', down, { capture: true, signal })
  window.addEventListener('pointermove', move, { capture: true, signal })
  window.addEventListener('pointerup', up, { capture: true, signal })
  window.addEventListener('pointercancel', up, { capture: true, signal })
  window.addEventListener('mousemove', mouse, { capture: true, signal })
  window.addEventListener('mousedown', many, { capture: true, signal })
  document.addEventListener('selectstart', selectStart, { capture: true, signal })
  document.addEventListener('selectionchange', kept, { signal })
  return () => {
    listening.abort()
    end()
  }
}

export function scrollAtEdge(host: HTMLElement, y: number): boolean {
  const height = host.ownerDocument.defaultView!.innerHeight
  const step = y < EDGE ? y - EDGE : y > height - EDGE ? y - (height - EDGE) : 0
  if (step) scrollerOf(host).scrollBy(0, Math.sign(step) * Math.min(Math.abs(step), EDGE))
  return !!step
}

function scrollerOf(element: HTMLElement): Element | Window {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY
    if ((overflow === 'auto' || overflow === 'scroll') && parent.scrollHeight > parent.clientHeight) return parent
  }
  return element.ownerDocument.defaultView!
}
