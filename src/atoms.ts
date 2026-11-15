/** What Aa draws as one thing out of the box: pictures, and people tagged by name. */
import { IMAGE, readPicture, writePicture, type AtomSyntax } from './markdown'
import { oneStep } from './history'
import { word } from './words'

/**
 * An atom the editor reads and draws: what it is in the text, and how it is
 * drawn into the element Aa gives it. What `draw` returns is called once the
 * atom leaves the page, to stop whatever it started.
 */
export type Atom = AtomSyntax & {
  draw?(element: HTMLElement, source: string): void | (() => void)
  /** A person tagged: Backspace takes the space written after it along with it, so one press removes the tag however it was made. */
  tag?: true
  /** A block that starts one, offered in the toolbar and the slash menu: its name, icon and first source. */
  insert?: { label: string; icon: string; source: string; keywords?: string; preview?(element: HTMLElement, context: { input: 'pointer' | 'keyboard' }): void | (() => void) }
}

/**
 * A person tagged by name, `@Name`: words in the document, drawn and removed as
 * one thing. `people` says who can be tagged, read each time so it can change;
 * the longest name that fits wins, and letters after it make it plain words.
 */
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

/** The narrowest a picture is sized to, in squares. */
const PICTURE_MIN = 4

/** One square in pixels where it is drawn, at the page's scale. */
export function squareIn(element: HTMLElement): number {
  const probe = document.createElement('span')
  probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--aa-unit, 20px)'
  element.append(probe)
  const width = probe.getBoundingClientRect().width
  probe.remove()
  return width || 20
}

/** A picture's own shape, height over width, once its image has loaded. */
const shapeOf = (element: HTMLElement) => { const image = element.querySelector('img'); return image?.naturalWidth ? image.naturalHeight / image.naturalWidth : null }

/**
 * A picture on the squares: as many whole squares wide as its Markdown asks (else its own size, up to
 * sixteen) and its place holds, and as many whole squares high as is nearest its own shape, the image
 * filling that box as `object-fit: cover` fills it. Fitted again whenever its place changes width.
 */
export function fitPicture(element: HTMLElement) {
  const image = element.querySelector('img')
  if (!image) return
  const fit = () => {
    const shape = shapeOf(element)
    if (!shape || !element.isConnected || element.hasAttribute('data-sizing')) return
    const unit = squareIn(element)
    const room = Math.floor(((element.closest('.aa-block') as HTMLElement | null)?.clientWidth ?? element.getBoundingClientRect().width) / unit)
    const asked = Number(element.dataset.width) || Math.floor(Math.min(16, image.naturalWidth / unit))
    const across = Math.max(1, Math.min(room || asked, asked))
    element.style.setProperty('--aa-picture-across', String(across))
    element.style.setProperty('--aa-picture-down', String(Math.max(1, Math.round(across * shape))))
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

/**
 * The pictures sized together with this one when its grip is pulled with Shift held: the others of a
 * like width in its row (beside it in its block, or in the other columns of its columns), within a
 * quarter of its squares and never fewer than two, so twelve takes eleven and fourteen but not sixteen.
 */
function picturesBeside(element: HTMLElement): HTMLElement[] {
  const across = (picture: HTMLElement) => Math.round(Number(picture.style.getPropertyValue('--aa-picture-across')) || Number(picture.dataset.width) || 0)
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

/**
 * The grip on a picture's end edge: pulled, the picture is a whole number of squares wide, from four
 * to as many as its line holds, and let go, its width is written into its Markdown as one step to undo
 * (`aa-atom-source`, handed to the editor). A double press gives the picture back its own size.
 */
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
  // Shift held over the grip names the pictures that would be sized with this one: the others of a like width in its row.
  let named: HTMLElement[] = []
  const name = (on: boolean) => {
    for (const other of named) other.removeAttribute('data-linked')
    named = on ? picturesBeside(element) : []
    for (const other of named) other.setAttribute('data-linked', '')
  }
  // Listened for only while the pointer is over the grip: a grip left without its leave being told (redrawn, or a pointer that jumped) lets go at the next key.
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
    const room = (target: HTMLElement) => Math.max(PICTURE_MIN, Math.floor(((target.closest('.aa-block') as HTMLElement | null)?.clientWidth ?? from) / unit))
    const most = room(element)
    // With Shift, the pictures of a like width in the row go with it, each to the same width as far as its own place holds.
    if (event.shiftKey && !named.length) name(true)
    const together = event.shiftKey ? [element, ...named] : [element]
    const before = together.map(target => Number(target.dataset.width) || null)
    const rooms = together.map(room)
    let squares = Math.round(from / unit)
    grip.setPointerCapture(event.pointerId)
    for (const target of together) target.setAttribute('data-sizing', '')
    // The edge follows the pointer exactly and the height steps by whole squares; the squares are where it lands.
    const set = (wanted: number) => {
      together.forEach((target, index) => {
        const width = Math.min(wanted, rooms[index])
        target.style.setProperty('--aa-picture-width', String(width)); target.dataset.width = String(Math.round(width))
        target.style.setProperty('--aa-picture-across', String(width))
        const shape = shapeOf(target)
        if (shape) target.style.setProperty('--aa-picture-down', String(Math.max(1, Math.round(width * shape))))
      })
    }
    const move = (moved: PointerEvent) => {
      const width = Math.min(most, Math.max(PICTURE_MIN, (from + moved.clientX - start) / unit))
      squares = Math.round(width)
      set(width)
    }
    const up = () => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up)
      for (const target of together) { target.removeAttribute('data-sizing'); target.setAttribute('data-settling', '') }
      void element.getBoundingClientRect()
      set(squares)
      // Every picture written at once is one step to undo, wherever its words are kept.
      oneStep(() => together.forEach((target, index) => { const width = Math.min(squares, rooms[index]); if (width !== before[index]) write(target, width) }))
      name(false)
      setTimeout(() => { for (const target of together) target.removeAttribute('data-settling') }, 160)
    }
    grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up)
  })
  grip.addEventListener('dblclick', event => { event.preventDefault(); event.stopPropagation(); if (written() !== null) write(element, null) })
  element.append(grip)
}

/**
 * A drawn picture made sizable: as wide as its Markdown says in squares (`![caption](address "w12")`),
 * or its own size up to sixteen, with the grip that sizes it. For a product's own picture atom too.
 */
export function sizePicture(element: HTMLElement, source: string) {
  const { alt, src, width } = readPicture(source)
  if (width) { element.dataset.width = String(width); element.style.setProperty('--aa-picture-width', String(width)) }
  pictureGrip(element, alt, src)
  fitPicture(element)
}

export interface ImageAtomOptions {
  /** Draw Markdown alt text as an editable caption. Defaults to true. */
  caption?: boolean
}

/** A sizable picture; hiding its caption preserves the image's alt text and Markdown. */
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

/** Open an empty caption from the editor's block menu. */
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

/** A picture with an editable caption, sized in whole squares. */
export const imageAtom: Atom = createImageAtom()
