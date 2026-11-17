import { pointAt } from './render'

export const SHIMMER = 900
const STAGGER = 60, STAGGERED = 6

export function lightness(color: string): number | null {
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(color)
  if (rgb) return (0.2126 * +rgb[1] + 0.7152 * +rgb[2] + 0.0722 * +rgb[3]) / 255
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(color)
  if (srgb) return 0.2126 * +srgb[1] + 0.7152 * +srgb[2] + 0.0722 * +srgb[3]
  const ok = /^ok(?:lch|lab)\(\s*([\d.]+)(%?)/.exec(color)
  if (ok) return ok[2] ? +ok[1] / 100 : +ok[1]
  const lab = /^(?:lch|lab)\(\s*([\d.]+)/.exec(color)
  if (lab) return +lab[1] / 100
  return null
}

export function shimmer(element: HTMLElement, ranges: readonly (readonly [number, number])[], root: Element = element.closest('dialog') ?? element.ownerDocument.body): () => void {
  const doc = element.ownerDocument, view = doc.defaultView
  if (!view || !ranges.length || !element.isConnected || view.matchMedia?.('(forced-colors: active)').matches) return () => {}
  const style = view.getComputedStyle(element)
  const color = ['--aa-shimmer', '--aa-accent'].map(name => style.getPropertyValue(name).trim()).find(Boolean)
  const light = lightness(style.color)
  const dark = light === null ? !!view.matchMedia?.('(prefers-color-scheme: dark)').matches : light > 0.5
  const pieces: HTMLElement[] = []
  ranges.forEach(([from, to], order) => {
    const range = doc.createRange()
    try {
      const start = pointAt(element, from), end = pointAt(element, to)
      range.setStart(start.node, start.offset); range.setEnd(end.node, end.offset)
    } catch { return }
    if (range.collapsed || typeof range.getClientRects !== 'function') return
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width <= 0 || rect.height <= 0) continue
      const piece = doc.createElement('div')
      piece.className = 'aa-shimmer'
      piece.setAttribute('aria-hidden', 'true')
      if (dark) piece.dataset.dark = ''
      Object.assign(piece.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, animationDelay: `${Math.min(order, STAGGERED) * STAGGER}ms` })
      if (color) piece.style.setProperty('--aa-shimmer-color', color)
      pieces.push(piece)
    }
  })
  if (!pieces.length) return () => {}
  root.append(...pieces)
  const done = () => {
    clearTimeout(timer)
    doc.removeEventListener('scroll', done, true)
    view.removeEventListener('resize', done)
    for (const piece of pieces) piece.remove()
  }
  const timer = setTimeout(done, SHIMMER + STAGGERED * STAGGER + 100)
  doc.addEventListener('scroll', done, true)
  view.addEventListener('resize', done)
  return done
}

export const PROMPT_HERE = '⟦here⟧'

export function glisten(elements: readonly Element[], _root?: Element): () => void {
  const marked: HTMLElement[] = []
  for (const element of elements) {
    if (!(element instanceof HTMLElement) || !element.isConnected) continue
    const view = element.ownerDocument.defaultView
    if (!view || view.matchMedia?.('(forced-colors: active)').matches) continue
    element.setAttribute('data-aa-glisten', '')
    element.style.setProperty('--aa-glisten-delay', `${(marked.length % 6) * 120}ms`)
    marked.push(element)
  }
  return () => { for (const element of marked) { element.removeAttribute('data-aa-glisten'); element.style.removeProperty('--aa-glisten-delay') } }
}
