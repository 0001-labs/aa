import type { Editor } from './editor'
import { OWN, scrollAtEdge } from './span'

const START = 5

type Press = { pointer: number; left: number; top: number; x: number; y: number; words: boolean; drawn: boolean; gaps: readonly boolean[]; first: number; last: number }

export function selectByBox(editor: Editor, root: Element, on: { may(): boolean; gaps(): readonly boolean[]; moved(): void; keepKeys(): void; placeCaret(x: number, y: number): void }, signal: AbortSignal): void {
  const host = editor.element, document = host.ownerDocument, window = document.defaultView!
  const box = document.createElement('div')
  box.className = 'aa-marquee'
  box.hidden = true
  root.append(box)
  signal.addEventListener('abort', () => { end(); box.remove() }, { once: true })

  let press: Press | null = null
  let frame = 0, swallow = false

  const overWords = (target: Element) => { const block = target.closest('.aa-block'), own = target.closest(OWN); return !!block && !(own && host.contains(own)) }
  const beside = (target: Element, x: number, y: number) => {
    if (!target.contains(host) || x >= document.documentElement.clientWidth) return false
    const area = host.getBoundingClientRect(), unit = parseFloat(getComputedStyle(host).getPropertyValue('--aa-unit')) || 20
    return y >= area.top - unit && y <= area.bottom + unit
  }

  const down = (event: PointerEvent) => {
    swallow = false
    if (press || event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || !on.may()) return
    const target = (event.target as Node | null)?.nodeType === 1 ? event.target as Element : null
    if (!target) return
    const inside = host.contains(target)
    if (inside ? !event.altKey || !overWords(target) : !beside(target, event.clientX, event.clientY)) return
    const area = host.getBoundingClientRect()
    press = { pointer: event.pointerId, left: event.clientX - area.left, top: event.clientY - area.top, x: event.clientX, y: event.clientY, words: inside, drawn: false, gaps: on.gaps(), first: -1, last: -1 }
    host.setAttribute('data-marquee', '')
    event.preventDefault()
  }

  const follow = () => {
    if (!press?.drawn) return
    const { gaps } = press
    const area = host.getBoundingClientRect(), startX = area.left + press.left, startY = area.top + press.top
    const left = Math.min(startX, press.x), right = Math.max(startX, press.x), top = Math.min(startY, press.y), bottom = Math.max(startY, press.y)
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` })
    const rects = Array.from(host.children, block => block.getBoundingClientRect())
    const touched = (rect: DOMRect) => rect.left < right && rect.right > left && rect.top < bottom && rect.bottom > top
    const chosen = rects.map((rect, index) => !gaps[index] && touched(rect)), first = chosen.indexOf(true), last = chosen.lastIndexOf(true)
    if (first === press.first && last === press.last) return
    press.first = first; press.last = last
    if (first < 0) { editor.dismiss(); return }
    if (press.y < startY) editor.selectBlocks(last, first)
    else editor.selectBlocks(first, last)
    on.moved()
  }

  const scroll = () => {
    if (frame || !press?.drawn) return
    frame = window.requestAnimationFrame(() => {
      frame = 0
      if (!press?.drawn || !scrollAtEdge(host, press.y)) return
      follow()
      scroll()
    })
  }

  const move = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.pointer) return
    if (!(event.buttons & 1)) { end(); return }
    if (!press.drawn && Math.hypot(event.clientX - press.x, event.clientY - press.y) < START) return
    if (!press.drawn) { press.drawn = true; box.hidden = false }
    press.x = event.clientX; press.y = event.clientY
    event.preventDefault()
    follow()
    scroll()
  }

  function end() {
    press = null
    box.hidden = true
    host.removeAttribute('data-marquee')
    if (frame) window.cancelAnimationFrame(frame)
    frame = 0
  }

  const up = (event: PointerEvent) => {
    if (!press || event.pointerId !== press.pointer) return
    const { drawn, words, first } = press
    end()
    if (drawn) {
      swallow = event.type === 'pointerup'
      if (first >= 0) on.keepKeys()
    } else if (words) on.placeCaret(event.clientX, event.clientY)
    else if (editor.selection()) editor.dismiss()
  }

  const click = (event: MouseEvent) => {
    if (!swallow) return
    swallow = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const hold = (event: Event) => { if (press) event.preventDefault() }
  const escape = (event: KeyboardEvent) => {
    if (!press || event.key !== 'Escape') return
    event.preventDefault()
    event.stopImmediatePropagation()
    end()
    editor.dismiss()
  }

  const early = { capture: true, signal }
  window.addEventListener('pointerdown', down, early)
  window.addEventListener('pointermove', move, early)
  window.addEventListener('pointerup', up, early)
  window.addEventListener('pointercancel', up, early)
  window.addEventListener('click', click, early)
  window.addEventListener('keydown', escape, early)
  window.addEventListener('blur', end, { signal })
  for (const type of ['mousedown', 'selectstart', 'dragstart']) window.addEventListener(type, hold, early)
}
