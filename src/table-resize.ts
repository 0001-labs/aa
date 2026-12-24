import { NARROWEST } from './table'

const SETTLE = 140

type Options = {
  readOnly(): boolean
  square(block: HTMLElement): number
  write(block: HTMLElement, widths: readonly number[]): HTMLElement | null
}

export function resizeColumns(host: HTMLElement, options: Options): () => void {
  const handleOf = (target: EventTarget | null) => (target as Element | null)?.closest?.<HTMLElement>('.ds-table-column-resize') ?? null
  const blockOf = (handle: HTMLElement) => handle.closest<HTMLElement>('.aa-block')!
  const handlesIn = (block: HTMLElement) => Array.from(block.querySelectorAll<HTMLElement>('.ds-table-column-resize'))
  const measured = (block: HTMLElement) => handlesIn(block).map(handle => handle.parentElement!.getBoundingClientRect().width)
  const apply = (block: HTMLElement, widths: readonly number[]) => block.style.setProperty('--aa-table-columns', widths.map(width => `${width}px`).join(' '))
  const inSquares = (widths: readonly number[], unit: number) => widths.map(width => Math.max(NARROWEST, Math.round(width / unit)))
  const reach = (handle: HTMLElement) => {
    const block = blockOf(handle)
    handle.style.setProperty('--ds-table-resize-height', `${block.getBoundingClientRect().height}px`)
    handle.setAttribute('aria-valuenow', String(Math.round(handle.parentElement!.getBoundingClientRect().width / options.square(block))))
  }

  let drag: { handle: HTMLElement; block: HTMLElement; pointer: number; index: number; start: number; before: number[]; written: string; widths: number[]; unit: number; rtl: boolean } | null = null

  const put = (block: HTMLElement, widths: readonly number[], index: number) => {
    const drawn = options.write(block, widths)
    const handle = drawn && handlesIn(drawn)[index]
    if (handle) { reach(handle); handle.focus({ preventScroll: true }) }
  }
  const stop = () => {
    if (!drag) return
    const { handle } = drag
    delete handle.dataset.resizing
    handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', cancel)
    drag = null
  }
  const move = (event: PointerEvent) => {
    if (!drag) return
    const moved = (event.clientX - drag.start) * (drag.rtl ? -1 : 1)
    drag.widths = drag.before.map((width, at) => at === drag!.index ? Math.max(NARROWEST * drag!.unit, width + moved) : width)
    apply(drag.block, drag.widths)
  }
  const restore = (block: HTMLElement, written: string) => { if (written) block.style.setProperty('--aa-table-columns', written); else block.style.removeProperty('--aa-table-columns') }
  const cancel = () => {
    if (!drag) return
    restore(drag.block, drag.written)
    stop()
  }
  const up = () => {
    if (!drag) return
    const { block, before, widths, written, unit, index } = drag
    if (widths[index] === before[index]) { cancel(); return }
    stop()
    const squares = inSquares(widths, unit), same = squares[index] === inSquares(before, unit)[index]
    const settle = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    block.toggleAttribute('data-settling', settle)
    void block.getBoundingClientRect()
    apply(block, squares.map(width => width * unit))
    const write = () => { block.removeAttribute('data-settling'); if (same) restore(block, written); else put(block, squares, index) }
    if (settle) setTimeout(write, SETTLE); else write()
  }
  const down = (event: PointerEvent) => {
    const handle = handleOf(event.target)
    if (!handle || event.button !== 0 || options.readOnly()) return
    event.preventDefault()
    const block = blockOf(handle)
    drag = {
      handle, block, pointer: event.pointerId, index: handlesIn(block).indexOf(handle), start: event.clientX, before: measured(block), widths: measured(block),
      written: block.style.getPropertyValue('--aa-table-columns'), unit: options.square(block), rtl: getComputedStyle(block).direction === 'rtl',
    }
    handle.dataset.resizing = ''
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(event.pointerId)
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', cancel)
  }
  const key = (event: KeyboardEvent) => {
    const handle = handleOf(event.target)
    if (!handle) return
    if (event.key === 'Escape' && drag) { event.preventDefault(); event.stopPropagation(); cancel(); return }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault(); event.stopPropagation()
    if (options.readOnly() || drag) return
    const block = blockOf(handle), unit = options.square(block), index = handlesIn(block).indexOf(handle)
    const rtl = getComputedStyle(block).direction === 'rtl'
    const squares = inSquares(measured(block), unit)
    squares[index] = Math.max(NARROWEST, squares[index] + (event.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1) * (event.shiftKey ? 5 : 1))
    put(block, squares, index)
  }
  const near = (event: Event) => { const handle = handleOf(event.target); if (handle) reach(handle) }
  host.addEventListener('pointerdown', down, true)
  host.addEventListener('keydown', key, true)
  host.addEventListener('pointerover', near)
  host.addEventListener('focusin', near)
  return () => {
    cancel()
    host.removeEventListener('pointerdown', down, true)
    host.removeEventListener('keydown', key, true)
    host.removeEventListener('pointerover', near)
    host.removeEventListener('focusin', near)
  }
}
