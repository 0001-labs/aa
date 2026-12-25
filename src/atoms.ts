import { IMAGE, readPicture, writePicture, type AtomSyntax } from './markdown'
import { oneStep } from './history'
import { word } from './words'

export type Atom = AtomSyntax & {
  draw?(element: HTMLElement, source: string): void | (() => void)
  tag?: true
  insert?: { label: string; icon: string; source: string; keywords?: string; preview?(element: HTMLElement, context: { input: 'pointer' | 'keyboard' }): void | (() => void) }
}

export function personAtom(people: () => readonly string[], colour?: (name: string) => string): Atom {
  return {
    name: 'person', tag: true,
    match(line, at) {
      if (line[at] !== '@' || (at > 0 && !/[\s([{>*_~]/.test(line[at - 1]))) return 0
      const rest = line.slice(at + 1).toLocaleLowerCase()
      const names = people().map(name => name.trim()).filter(Boolean).sort((a, b) => b.length - a.length)
      const name = names.find(each => rest.startsWith(each.toLocaleLowerCase()) && !/[\p{L}\p{N}_-]/u.test(rest[each.length] ?? ''))
      return name ? name.length + 1 : 0
    },
    draw(element, source) {
      element.textContent = source
      const color = colour?.(source.slice(1))
      if (color) element.style.setProperty('--aa-person', color)
    },
  }
}

const PICTURE_MIN = 4
const onGrid = (squares: number) => Math.max(0.5, Math.round(squares * 2) / 2)
const roomFor = (width: number, unit: number) => Math.floor(width / unit * 2 + 0.01) / 2

export function squareIn(element: HTMLElement): number {
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--aa-unit, 20px)'
  element.append(probe)
  const width = probe.getBoundingClientRect().width
  probe.remove()
  return width || 20
}

function setPictureFrame(element: HTMLElement, across: number, image = element.querySelector('img')) {
  element.style.setProperty('--aa-picture-across', String(across))
  if (image?.naturalWidth && image.naturalHeight) {
    const rows = onGrid(across * image.naturalHeight / image.naturalWidth)
    element.style.setProperty('--aa-picture-down', String(rows))
  }
}

export function fitPicture(element: HTMLElement) {
  const image = element.querySelector('img')
  if (!image) return
  const fit = () => {
    if (!image.naturalWidth || !image.naturalHeight || !element.isConnected || element.hasAttribute('data-sizing')) return
    const unit = squareIn(element)
    const room = roomFor((element.closest('.aa-block') as HTMLElement | null)?.clientWidth ?? element.getBoundingClientRect().width, unit)
    const asked = Number(element.dataset.width) || onGrid(Math.min(16, image.naturalWidth / unit))
    const across = Math.min(room || asked, asked)
    setPictureFrame(element, across, image)
    element.setAttribute('data-fitted', '')
  }
  image.addEventListener('load', fit)
  if (image.complete) fit()
  const block = element.closest('.aa-block') ?? element.parentElement
  if (block && typeof ResizeObserver !== 'undefined') {
    const watch = new ResizeObserver(() => { if (!element.isConnected) { watch.disconnect(); return } fit() })
    watch.observe(block)
  }
}

function picturesBeside(element: HTMLElement): HTMLElement[] {
  const across = (picture: HTMLElement) => Number(picture.style.getPropertyValue('--aa-picture-across')) || Number(picture.dataset.width) || 0
  const width = across(element)
  if (!width) return []
  const near = Math.max(2, Math.round(width / 4))
  const block = element.closest('.aa-block')
  const row = element.closest('.aa-columns')
  const scope = row ?? block
  if (!scope) return []
  return Array.from(scope.querySelectorAll<HTMLElement>('.aa-atom[data-atom="image"]')).filter(other => other !== element
    && across(other) > 0 && Math.abs(across(other) - width) <= near
    && (row ? other.closest('.aa-columns') === row : other.closest('.aa-block') === block))
}

function pictureGrip(element: HTMLElement, alt: string, src: string) {
  const grip = document.createElement('span')
  grip.className = 'aa-picture-grip'
  grip.setAttribute('data-aa-interactive', '')
  grip.setAttribute('role', 'separator')
  grip.setAttribute('aria-orientation', 'vertical')
  grip.setAttribute('aria-label', word('Picture width'))
  grip.contentEditable = 'false'
  const written = () => Number(element.dataset.width) || null
  const write = (target: HTMLElement, squares: number | null) => {
    const picture = readPicture(target.dataset.source ?? '')
    target.dispatchEvent(new CustomEvent('aa-atom-source', { bubbles: true, detail: { source: target === element ? writePicture(alt, src, squares) : writePicture(picture.alt, picture.src, squares) } }))
  }
  let named: HTMLElement[] = []
  const name = (on: boolean) => {
    for (const other of named) other.removeAttribute('data-linked')
    named = on ? picturesBeside(element) : []
    for (const other of named) other.setAttribute('data-linked', '')
  }
  const leave = () => { name(false); document.removeEventListener('keydown', shift); document.removeEventListener('keyup', shift) }
  const shift = (event: KeyboardEvent) => {
    if (element.hasAttribute('data-sizing')) return
    if (!grip.isConnected || !grip.matches(':hover')) { leave(); return }
    if (event.key === 'Shift') name(event.type === 'keydown')
  }
  grip.addEventListener('pointerenter', event => { name(event.shiftKey); document.addEventListener('keydown', shift); document.addEventListener('keyup', shift) })
  grip.addEventListener('pointerleave', () => { if (!element.hasAttribute('data-sizing')) leave() })
  grip.addEventListener('pointerdown', event => {
    if (event.button !== 0 || element.closest('.aa-block')?.getAttribute('data-readonly') === 'true') return
    event.preventDefault(); event.stopPropagation()
    const unit = squareIn(element)
    const start = event.clientX, from = element.getBoundingClientRect().width
    const room = (target: HTMLElement) => Math.max(PICTURE_MIN, roomFor((target.closest('.aa-block') as HTMLElement | null)?.clientWidth ?? from, unit))
    const most = room(element)
    if (event.shiftKey && !named.length) name(true)
    const together = event.shiftKey ? [element, ...named] : [element]
    const before = together.map(target => Number(target.dataset.width) || null)
    const rooms = together.map(room)
    let squares = onGrid(from / unit)
    grip.setPointerCapture(event.pointerId)
    for (const target of together) target.setAttribute('data-sizing', '')
    const set = (wanted: number) => {
      together.forEach((target, index) => {
        const width = Math.min(wanted, rooms[index])
        target.style.setProperty('--aa-picture-width', String(width)); target.dataset.width = String(onGrid(width))
        setPictureFrame(target, width)
      })
    }
    const move = (moved: PointerEvent) => {
      const width = Math.min(most, Math.max(PICTURE_MIN, (from + moved.clientX - start) / unit))
      squares = onGrid(width)
      set(width)
    }
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up)
      for (const target of together) { target.removeAttribute('data-sizing'); target.setAttribute('data-settling', '') }
      void element.getBoundingClientRect()
      set(squares)
      oneStep(() => together.forEach((target, index) => { const width = Math.min(squares, rooms[index]); if (width !== before[index]) write(target, width) }))
      name(false)
      setTimeout(() => { for (const target of together) target.removeAttribute('data-settling') }, 160)
    }
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up)
  })
  grip.addEventListener('dblclick', event => { event.preventDefault(); event.stopPropagation(); if (written() !== null) write(element, null) })
  element.append(grip)
}

export function sizePicture(element: HTMLElement, source: string) {
  const { alt, src, width } = readPicture(source)
  if (width) { element.dataset.width = String(width); element.style.setProperty('--aa-picture-width', String(width)) }
  pictureGrip(element, alt, src)
  fitPicture(element)
}

export interface ImageAtomOptions {
  caption?: boolean
}

export function createImageAtom({ caption: showCaption = true }: ImageAtomOptions = {}): Atom {
  return {
    ...IMAGE,
    draw(element, source) {
      const { alt, src } = readPicture(source)
      const extension = src.split(/[?#]/)[0].split('.').pop()?.toLowerCase()
      if (/^data:(audio|video)\//.test(src) || (extension && /^(mp4|webm|mov|mp3|wav|ogg|m4a)$/.test(extension))) {
        const media = document.createElement(/^data:video\//.test(src) || /^(mp4|webm|mov)$/.test(extension ?? '') ? 'video' : 'audio')
        media.src = src; media.controls = true; media.preload = 'metadata'
        media.setAttribute('aria-label', alt)
        element.append(media)
      } else {
        const image = document.createElement('img')
        image.src = src; image.alt = alt; image.loading = 'lazy'; image.draggable = false
        element.append(image)
        sizePicture(element, source)
      }
      if (showCaption) {
        const caption = document.createElement('span'); caption.className = 'aa-caption'; caption.textContent = alt; caption.contentEditable = 'true'; caption.dataset.placeholder = word('Add a caption'); element.append(caption)
      }
    },
  }
}

export function addPictureCaption(caption: HTMLElement) {
  caption.dataset.open = ''
  caption.addEventListener('blur', () => { delete caption.dataset.open }, { once: true })
  caption.focus()
  const src = caption.parentElement?.querySelector('img')?.getAttribute('src') ?? ''
  const encoded = src.startsWith('data:') ? src.split('#')[1] ?? '' : src.split(/[?#]/)[0].split('/').pop() ?? ''
  let name: string
  try { name = decodeURIComponent(encoded) } catch { return }
  if (/^(?:screen[ _-]?shot|skærmbillede)(?:[ ._-]|$)/i.test(name)) {
    caption.textContent = name
    caption.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

export const imageAtom: Atom = createImageAtom()
