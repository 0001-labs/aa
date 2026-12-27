import type { CommentPlace, CommentRange } from './comments'
import { quoteOf } from './comment-anchors'
import { lazy } from './lazy'
import { watchLayout } from './selection'

const CARD = 11, ASIDE = 2
const carrying = lazy(() => import('./carry-message'))

export type CommentsLayout = {
  rectOf(from: number, to: number): DOMRect | null
  blockAt(y: number): { from: number; to: number } | null
  chosen(whole: boolean): { from: number; to: number } | null
}

export type LayerThread = CommentRange & { id: string; orphaned?: boolean; unread?: boolean; resolvedAt?: number }

export type CommentsLayerOptions = {
  host: HTMLElement
  root: Element
  tray?: HTMLElement
  layout: CommentsLayout
  value(): string
  unit(): number
  open(id: string): void
  draw(id: string, button: HTMLElement): void
  look(id: string): string
  move?(id: string, range: CommentRange): void
}

export type CommentsLayer = {
  draw(threads: readonly LayerThread[], openId: string | null, movable: boolean): void
  rectsOf(id: string): DOMRect[]
  cardOf(id: string): HTMLElement | null
  cover(area: DOMRect | null): void
  holds(node: Node): boolean
  spot(x: number, y: number): CommentRange
  destroy(): void
}

type Mark = { button: HTMLButtonElement; thread: LayerThread; look: string; stop?: () => void }

export function createCommentsLayer(options: CommentsLayerOptions): CommentsLayer {
  const { host, root, tray, layout } = options
  const document = host.ownerDocument, view = document.defaultView!
  const layer = document.createElement('div')
  layer.className = 'aa-ui aa-comments-layer'
  const frame = document.createElement('div')
  frame.className = 'aa-comment-frame'
  frame.hidden = true
  layer.append(frame)
  const marks = new Map<string, Mark>()
  let openId: string | null = null
  let hovered: string | null = null
  let carried: string | null = null
  let movable = false
  let scheduled = 0

  const inTray = (thread: LayerThread) => !!tray && (!!thread.orphaned || !!thread.resolvedAt || (thread.kind === 'message' && !thread.quote && !thread.place))
  const anchorOf = (thread: LayerThread): DOMRect => {
    const box = host.getBoundingClientRect()
    if (thread.quote && !thread.orphaned) return layout.rectOf(thread.from, thread.to) ?? new DOMRect(box.left, box.top, box.width, options.unit())
    return new DOMRect(box.left, box.top, box.width, options.unit())
  }

  const place = () => {
    scheduled = 0
    if (carried) return
    const unit = options.unit(), box = host.getBoundingClientRect()
    const shown = [...marks.values()].filter(({ button }) => button.parentElement === layer)
    if (!shown.length) { frame.hidden = true; return }
    const origin = layer.getBoundingClientRect(), width = document.documentElement.clientWidth
    const room = width - unit / 2
    const gutter = box.right + unit <= width ? box.right : box.right - unit
    const put = (element: HTMLElement, left: number, top: number) => { element.style.left = `${left - origin.left}px`; element.style.top = `${top - origin.top}px` }
    const lineOf = (at: DOMRect) => {
      const block = layout.blockAt(at.top + 1), rect = block && layout.rectOf(block.from, block.to)
      return rect ? rect.top + Math.round((at.top - rect.top) / unit) * unit : at.top
    }
    const onWords = (left: number, top: number, height: number) => {
      if (left >= box.right) return false
      for (let y = top + unit / 2; y < top + height; y += unit) {
        const block = layout.blockAt(y), rect = block && layout.rectOf(block.from, block.to)
        if (rect && rect.top <= y && y <= rect.bottom && left < rect.right) return true
      }
      return false
    }
    const rows = shown.map(mark => { const at = anchorOf(mark.thread); return { ...mark, at, line: mark.thread.place ? at.top : lineOf(at) } }).sort((a, b) => a.at.top - b.at.top || a.at.left - b.at.left)
    let pinFloor = -Infinity, cardFloor = -Infinity
    for (const { button, thread, at, line } of rows) {
      const beside = thread.kind !== 'element' && !thread.place
      const left = thread.place ? at.left + thread.place.x * unit : box.right + ASIDE * unit
      const fits = left + CARD * unit <= room
      button.hidden = !thread.kind && !fits
      if (button.hidden) continue
      const pinned = thread.kind === 'element' || (!fits && left >= box.right - unit)
      button.toggleAttribute('data-pinned', pinned)
      if (pinned) {
        const top = Math.max(at.top, pinFloor)
        pinFloor = top + unit
        put(button, gutter, top)
        continue
      }
      const top = beside ? Math.max(line, cardFloor) : at.top + (thread.place?.y ?? 0) * unit
      const start = Math.max(unit / 2, Math.min(left, room - CARD * unit)), height = button.offsetHeight
      put(button, start, top)
      button.toggleAttribute('data-over', !beside && onWords(start, top, height))
      if (beside) cardFloor = top + height + unit
    }
    const framed = marks.get(hovered ?? openId ?? '')
    const rect = framed && !framed.thread.orphaned && framed.thread.quote ? anchorOf(framed.thread) : null
    frame.hidden = !rect
    if (rect) { put(frame, rect.left - 2, rect.top - 2); frame.style.width = `${rect.width + 4}px`; frame.style.height = `${rect.height + 4}px` }
  }
  const schedule = () => { if (!scheduled) scheduled = view.requestAnimationFrame(place) }

  const spot = (x: number, y: number): CommentRange => {
    const unit = options.unit(), block = layout.blockAt(y)
    const rect = block && layout.rectOf(block.from, block.to), box = host.getBoundingClientRect()
    const from = block && rect ? block.from : 0, to = block && rect ? block.to : 0
    const place: CommentPlace = { x: Math.round((x - (rect ?? box).left) / unit), y: Math.round((y - (rect ?? box).top) / unit) }
    return { from, to, quote: quoteOf(options.value(), from, to), kind: 'message', place }
  }

  const carry = (id: string, button: HTMLButtonElement) => carrying.when(({ carryMessage }) => carryMessage(button, host, options.unit, {
    may: () => movable && !!options.move && marks.get(id)?.thread.kind === 'message' && !marks.get(id)?.thread.resolvedAt,
    lift: () => { carried = id; button.setAttribute('data-carried', '') },
    drop: moved => {
      const box = button.getBoundingClientRect()
      carried = null
      button.removeAttribute('data-carried')
      if (moved) options.move?.(id, spot(box.left, box.top))
      schedule()
    },
  }))

  const make = (thread: LayerThread): Mark => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'aa-comment-mark'
    button.dataset.comment = thread.id
    button.addEventListener('click', event => { event.preventDefault(); if (thread.id !== 'draft') options.open(thread.id) })
    button.addEventListener('pointerenter', () => { hovered = thread.id; schedule() })
    button.addEventListener('pointerleave', () => { if (hovered === thread.id) { hovered = null; schedule() } })
    button.addEventListener('keydown', event => {
      const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[event.key]
      const mark = marks.get(thread.id)
      if (!by || !mark || mark.thread.kind !== 'message' || button.parentElement !== layer || !movable || !options.move) return
      event.preventDefault()
      const box = button.getBoundingClientRect(), unit = options.unit(), step = event.shiftKey ? 4 : 1
      options.move(thread.id, spot(box.left + by[0] * step * unit, box.top + by[1] * step * unit))
    })
    return { button, thread, look: '', stop: thread.kind === 'message' && thread.id !== 'draft' ? carry(thread.id, button) : undefined }
  }
  const drop = (id: string) => { const mark = marks.get(id); mark?.stop?.(); mark?.button.remove(); marks.delete(id); if (hovered === id) hovered = null }

  const stopWatching = watchLayout(view, host, schedule)
  const settled = new view.MutationObserver(schedule)
  settled.observe(host, { childList: true, subtree: true, characterData: true })
  host.addEventListener('load', schedule, true)

  return {
    draw(threads, open, canMove) {
      openId = open
      movable = canMove
      const wanted = new Set(threads.map(thread => thread.id))
      for (const id of [...marks.keys()]) if (!wanted.has(id)) drop(id)
      for (const thread of threads) {
        let mark = marks.get(thread.id)
        if (!mark) marks.set(thread.id, mark = make(thread))
        mark.thread = thread
        const { button } = mark, look = options.look(thread.id)
        if (mark.look !== look) { mark.look = look; options.draw(thread.id, button) }
        button.toggleAttribute('data-unread', !!thread.unread)
        button.toggleAttribute('data-open', thread.id === open)
        button.toggleAttribute('data-movable', canMove && thread.kind === 'message' && !thread.resolvedAt)
        button.dataset.kind = thread.kind ?? 'text'
        const home = inTray(thread) ? tray! : layer
        if (button.parentElement !== home) {
          button.removeAttribute('data-pinned'); button.hidden = false; button.style.left = button.style.top = ''
          home.append(button)
        }
      }
      if (tray) {
        const kept = threads.map(thread => marks.get(thread.id)!.button).filter(button => button.parentElement === tray)
        kept.forEach((button, index) => { if (tray.children[index] !== button) tray.insertBefore(button, tray.children[index] ?? null) })
        tray.classList.add('aa-ui', 'aa-comments', 'aa-comments-tray')
        tray.toggleAttribute('data-empty', !kept.length)
      }
      const floating = [...marks.values()].some(mark => mark.button.parentElement === layer)
      if (floating && !layer.isConnected) root.append(layer)
      else if (!floating && layer.isConnected) layer.remove()
      place()
    },
    rectsOf(id) { const mark = marks.get(id); return mark?.button.isConnected ? [mark.button.getBoundingClientRect()] : [] },
    cardOf(id) { const button = marks.get(id)?.button; return button?.isConnected && !button.hidden && button.dataset.kind !== 'element' && !button.hasAttribute('data-pinned') ? button : null },
    cover(area) {
      for (const { button } of marks.values()) {
        const box = button.getBoundingClientRect()
        button.toggleAttribute('data-covered', !!area && button.parentElement === layer && !button.hasAttribute('data-open') && box.left < area.right && area.left < box.right && box.top < area.bottom && area.top < box.bottom)
      }
    },
    holds: node => layer.contains(node) || !!tray?.contains(node),
    spot,
    destroy() {
      stopWatching()
      settled.disconnect()
      host.removeEventListener('load', schedule, true)
      if (scheduled) view.cancelAnimationFrame(scheduled)
      for (const id of [...marks.keys()]) drop(id)
      layer.remove()
      if (tray) { tray.classList.remove('aa-ui', 'aa-comments', 'aa-comments-tray'); tray.removeAttribute('data-empty') }
    },
  }
}
