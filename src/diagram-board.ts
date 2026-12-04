import { DIAGRAM_COLORS, diagramFenceWrapped, diagramWraps, layoutDiagram, type Diagram, type DiagramColor, type DiagramGroup } from './diagram-language'
import { addGroup, addJoin, colorTarget, deleteTarget, freeName, joinKind, moveGroup, referenceOf, renameTarget, resizeGroup, type DiagramTarget } from './diagram-edit'
import { openPrompt, type OpenPrompt } from './prompt'
import { createGrid, type GridController, type GridGesture, type GridPoint, type GridPress } from './vendor/drag/grid'
import styles from './diagram-board.css?inline'
import boxIcon from '@0001-labs/design-system-1/ds1/x-icon/box.svg?raw'
import noteIcon from './icons/note.svg?raw'
import connectIcon from '@0001-labs/design-system-1/ds1/x-icon/connect.svg?raw'
import arrowIcon from '@0001-labs/design-system-1/ds1/x-icon/right.svg?raw'
import deleteIcon from './icons/delete.svg?raw'
import wrapIcon from '@0001-labs/design-system-1/ds1/x-icon/column.svg?raw'
import { word } from './words'

type DrawingElement = HTMLElement & { source?: string; diagram: Diagram; drawn?: () => void; updateComplete: Promise<boolean> }

type Mode = 'choose' | 'line' | 'arrow'
type Rect = { x: number; y: number; w: number; h: number }
type State = { block: number; mode: Mode; target: DiagramTarget | null; renaming: DiagramTarget | null; active: boolean; keep: boolean; said: string }

const COLOR_NAMES: Record<DiagramColor, string> = { 'light-green': 'Green', 'light-blue': 'Blue', pink: 'Pink', yellow: 'Yellow', orange: 'Orange', red: 'Red', white: 'White' }
const CHIPS: Record<DiagramColor, string> = {
  'light-green': 'var(--ds-apple-green, var(--apple-green, #99ff73))',
  'light-blue': 'var(--ds-zenith-blue, var(--zenith-blue, #ccccff))',
  pink: 'var(--ds-pink, var(--pink, #f5aad1))',
  yellow: 'var(--ds-yellow, var(--yellow, #eaff00))',
  orange: 'var(--ds-orange, var(--orange, #fec20d))',
  red: 'var(--ds-tuned-red, var(--tuned-red, #ff5f5f))',
  white: 'light-dark(var(--ds-slate-light, #e6e6e6), var(--ds-white, #fff))',
}
const KIND_NAMES: Record<DiagramGroup['kind'], string> = { box: 'item', stack: 'group', 'post-it': 'note', month: 'month', grid: 'grid', chart: 'chart' }
const NEAR_LINE = 0.3
const SETTLE = 330
const SIZES = { box: { w: 4, h: 1 }, 'post-it': { w: 8, h: 8 } } as const
const HELP = 'Tab chooses each item and line. Arrows move what is chosen, Alt and arrows size it, Enter or a click writes in it, L or A joins it to another, I adds an item, N a note, Delete takes it away.'

const states = new WeakMap<Element, State>()
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const svgMask = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
const same = (a: DiagramTarget | null, b: DiagramTarget | null) => JSON.stringify(a) === JSON.stringify(b)

let liveRegion: HTMLElement | undefined
function say(message: string) {
  if (!message || typeof document === 'undefined') return
  if (!liveRegion?.isConnected) {
    liveRegion = document.createElement('div')
    liveRegion.setAttribute('aria-live', 'polite')
    liveRegion.setAttribute('aria-atomic', 'true')
    Object.assign(liveRegion.style, { position: 'absolute', width: '1px', height: '1px', margin: '-1px', padding: '0', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: '0' })
    document.body.append(liveRegion)
  }
  liveRegion.textContent = message
}

const Base = typeof HTMLElement === 'undefined' ? (class {} as typeof HTMLElement) : HTMLElement

export class AaDiagramBoardElement extends Base {
  #open = '```diagram'
  #close = '```'
  #source = ''
  #layout: Diagram = layoutDiagram('')
  #drawing: DrawingElement | null = null
  #paper!: HTMLElement
  #ring!: HTMLElement
  #aim!: HTMLElement
  #grip!: HTMLElement
  #ghost!: HTMLElement
  #lines!: SVGSVGElement
  #rename!: HTMLInputElement
  #tools!: HTMLElement
  #colors!: HTMLElement
  #probe!: HTMLElement
  #buttons!: { box: HTMLButtonElement; postIt: HTMLButtonElement; line: HTMLButtonElement; arrow: HTMLButtonElement; color: HTMLButtonElement; colors: HTMLButtonElement[]; wrap: HTMLButtonElement; delete: HTMLButtonElement }
  #state: State = { block: -1, mode: 'choose', target: null, renaming: null, active: false, keep: false, said: '' }
  #grid: GridController | null = null
  #asking: OpenPrompt | null = null
  #carrying = false
  #stop: (() => void)[] = []

  set block(value: { source: string; tag: string }) {
    const lines = value.source.replace(/\r\n?/g, '\n').split('\n')
    this.#open = lines[0] ?? '```diagram'
    this.#close = lines.length > 1 ? lines[lines.length - 1] : '```'
    this.#source = lines.slice(1, -1).join('\n')
    this.#layout = layoutDiagram(this.#source)
    if (!this.shadowRoot) this.#build(value.tag)
    this.#drawing!.toggleAttribute('wrap', diagramWraps(this.#open))
    this.#drawing!.setAttribute('source', this.#source)
  }

  #build(tag: string) {
    const root = this.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = styles
    const part = <K extends keyof HTMLElementTagNameMap>(name: K, className: string, hidden = false) => Object.assign(document.createElement(name), { className, hidden })
    this.#probe = part('div', 'probe')
    this.#tools = part('div', 'tools')
    this.#tools.setAttribute('role', 'toolbar')
    this.#tools.setAttribute('aria-label', word('Diagram'))
    this.#colors = part('div', 'colors', true)
    this.#colors.setAttribute('role', 'menu')
    this.#colors.setAttribute('aria-label', word('Colour'))
    if ('popover' in HTMLElement.prototype) this.#colors.setAttribute('popover', 'manual')
    this.#paper = part('div', 'paper')
    this.#drawing = document.createElement(tag) as DrawingElement
    const layer = part('div', 'layer')
    this.#ring = part('div', 'ring', true)
    this.#aim = part('div', 'ring aim', true)
    this.#grip = part('div', 'grip', true)
    this.#ghost = part('div', 'ghost-box', true)
    this.#lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    this.#lines.setAttribute('class', 'lines')
    this.#lines.setAttribute('aria-hidden', 'true')
    this.#rename = Object.assign(part('input', 'rename', true), { type: 'text', spellcheck: false })
    this.#rename.setAttribute('aria-label', word('Name'))
    layer.append(this.#ring, this.#aim, this.#ghost, this.#lines, this.#grip, this.#rename)
    this.#paper.append(document.createElement('slot'), layer)
    root.append(style, this.#probe, this.#paper, this.#tools, this.#colors)
    this.append(this.#drawing)

    const button = (english: string, run: () => void, content: HTMLElement) => {
      const label = word(english)
      const node = document.createElement('button')
      node.type = 'button'; node.title = label; node.setAttribute('aria-label', label)
      node.append(content)
      node.addEventListener('click', event => { event.stopPropagation(); run() })
      return node
    }
    const icon = (svg: string) => { const node = part('span', 'icon'); node.style.setProperty('--icon', svgMask(svg)); return node }
    const gap = () => part('span', 'gap')
    const chip = (color: DiagramColor | null) => {
      const node = part('span', 'chip')
      if (color) node.style.setProperty('--chip', CHIPS[color]); else node.dataset.none = ''
      return node
    }
    this.#buttons = {
      box: button('Item (I)', () => this.#add('box'), icon(boxIcon)),
      postIt: button('Note (N)', () => this.#add('post-it'), icon(noteIcon)),
      line: button('Line (L)', () => this.#lineTool('line'), icon(connectIcon)),
      arrow: button('Arrow (A)', () => this.#lineTool('arrow'), icon(arrowIcon)),
      color: button('Colour', () => this.#pickColour(), chip(null)),
      colors: [null, ...DIAGRAM_COLORS].map(color => {
        const entry = button(color ? COLOR_NAMES[color] : 'No colour', () => { this.#closeColours(); this.#colour(color) }, chip(color))
        entry.setAttribute('role', 'menuitemradio')
        entry.append(Object.assign(document.createElement('span'), { textContent: word(color ? COLOR_NAMES[color] : 'No colour') }))
        return entry
      }),
      wrap: button('Fit the width', () => this.#wrap(), icon(wrapIcon)),
      delete: button('Delete', () => this.#delete(), icon(deleteIcon)),
    }
    const { box, postIt, line, arrow, color, colors } = this.#buttons
    color.setAttribute('aria-haspopup', 'menu')
    color.setAttribute('aria-expanded', 'false')
    const last = gap(); last.classList.add('for-touch'); this.#buttons.delete.classList.add('for-touch')
    this.#tools.append(box, postIt, gap(), line, arrow, gap(), color, gap(), this.#buttons.wrap, last, this.#buttons.delete)
    this.#colors.append(...colors)
    this.#drawTools()
  }

  connectedCallback() {
    const host = this.#host()
    const block = this.#blockElement()
    const editable = !!this.shadowRoot && !!host && !!block && block.dataset.readonly !== 'true'
    this.toggleAttribute('data-editable', editable)
    this.toggleAttribute('data-aa-interactive', editable)
    if (!editable || !host || !block) return
    this.tabIndex = 0
    this.setAttribute('role', 'application')
    this.setAttribute('aria-roledescription', 'diagram')
    this.setAttribute('aria-label', word('Diagram'))
    this.setAttribute('aria-description', word(HELP))
    const index = Array.from(host.children).indexOf(block)
    const before = states.get(host)
    this.#state = before && before.block === index ? before : { block: index, mode: 'choose', target: null, renaming: null, active: false, keep: false, said: '' }
    states.set(host, this.#state)
    const listen = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options)
      this.#stop.push(() => target.removeEventListener(type, handler as EventListener, options))
    }
    const grid = this.#grid = createGrid()
    this.#stop.push(
      grid.surface({ element: this.#paper, unit: () => this.#unit(), press: press => this.#press(press) }),
      grid.source({ element: this.#buttons.box, surface: this.#paper, press: press => this.#placing('box', press) }),
      grid.source({ element: this.#buttons.postIt, surface: this.#paper, press: press => this.#placing('post-it', press) }),
      () => grid.destroy(),
    )
    listen(this.#paper, 'pointermove', event => this.#hover(event))
    listen(this.#paper, 'pointerleave', () => this.removeAttribute('data-over'))
    listen(this.#paper, 'dblclick', event => this.#doubleClick(event))
    listen(this.#tools, 'pointerdown', event => { event.preventDefault(); event.stopPropagation(); this.#activate() })
    listen(this, 'keydown', event => this.#key(event))
    listen(this, 'focusin', () => { if (!this.#state.active && this.#editable()) { this.#state.active = true; this.#show(true) } })
    listen(this, 'focusout', event => this.#focusOut(event))
    listen(this.#rename, 'blur', () => { if (!this.#rename.hidden) this.#finishRename(true) })
    listen(this.#colors, 'pointerdown', event => { event.preventDefault(); event.stopPropagation() })
    listen(this.#colors, 'keydown', event => this.#colourKey(event))
    listen(window, 'scroll', () => this.#closeColours(), { capture: true, passive: true })
    listen(window, 'resize', () => this.#closeColours())
    for (const type of ['keyup', 'keypress', 'beforeinput', 'input', 'paste', 'cut', 'copy', 'compositionstart', 'compositionupdate', 'compositionend', 'click', 'dblclick'] as const) {
      listen(this, type, event => event.stopPropagation())
    }
    if (this.#state.active) {
      this.#state.keep = false
      this.#show(true)
      if (this.#state.said) { say(this.#state.said); this.#state.said = '' }
      queueMicrotask(() => {
        if (!this.isConnected) return
        if (this.#state.renaming) this.#startRename(this.#state.renaming)
        else this.focus({ preventScroll: true })
      })
    }
  }

  disconnectedCallback() {
    if (!this.shadowRoot) return
    this.#stop.forEach(stop => stop())
    this.#stop = []
    this.#grid = null
    this.#carrying = false
    if (!this.#state.keep) this.#asking?.close()
    this.#closeColours()
  }

  #host(): HTMLElement | null { return this.closest('.aa') as HTMLElement | null }
  #blockElement(): HTMLElement | null { return this.closest('.aa-block') as HTMLElement | null }
  #editable(): boolean { return this.hasAttribute('data-editable') && this.#blockElement()?.dataset.readonly !== 'true' }

  #unit(): number { return this.#probe.getBoundingClientRect().width || 20 }

  #activate() {
    if (!this.#editable()) return
    const host = this.#host()
    if (host) states.set(host, this.#state)
    if (!this.#state.active) { this.#state.active = true; this.#show(true) }
    if (this.shadowRoot?.activeElement !== this.#rename) this.focus({ preventScroll: true })
  }

  #focusOut(event: FocusEvent) {
    if (this.#state.keep || this.contains(event.relatedTarget as Node | null) || event.relatedTarget === this) return
    queueMicrotask(() => {
      if (!this.isConnected || this.#state.keep || this.matches(':focus-within') || this.shadowRoot?.activeElement) return
      this.#grid?.cancel()
      this.#state.active = false
      this.#state.target = null
      this.#state.mode = 'choose'
      this.#show(false)
    })
  }

  #show(active: boolean) {
    this.toggleAttribute('data-active', active)
    this.#drawing?.toggleAttribute('data-editing', active)
    this.dataset.mode = this.#state.mode
    this.#size(this.#layout)
    this.#drawTools()
    this.#drawChoice()
    if (!active) this.#closeColours()
  }

  #size(layout: Diagram) {
    this.style.setProperty('--board-columns', String(Math.max(layout.columns + 4, this.#layout.columns + 4, 12)))
    this.style.setProperty('--board-rows', String(Math.max(layout.rows + 3, this.#layout.rows + 3, 6)))
  }

  #pickColour() {
    if (!this.#colors.hidden) { this.#closeColours(); return }
    this.#colors.hidden = false
    this.#buttons.color.setAttribute('aria-expanded', 'true')
    try { if (this.#colors.hasAttribute('popover')) this.#colors.showPopover() } catch {}
    const tool = this.#buttons.color.getBoundingClientRect(), unit = this.#unit(), height = this.#colors.offsetHeight
    this.#colors.style.left = `${Math.max(0, Math.min(tool.left, window.innerWidth - this.#colors.offsetWidth))}px`
    this.#colors.style.top = `${tool.bottom + unit / 2 + height <= window.innerHeight ? tool.bottom + unit / 2 : Math.max(0, tool.top - unit / 2 - height)}px`
    const current = this.#buttons.colors.find(entry => entry.getAttribute('aria-checked') === 'true') ?? this.#buttons.colors[0]
    if (this.matches(':focus-visible') || this.shadowRoot?.activeElement === this.#buttons.color) current.focus({ preventScroll: true })
  }

  #closeColours() {
    if (!this.#colors || this.#colors.hidden) return
    this.#colors.hidden = true
    this.#buttons.color.setAttribute('aria-expanded', 'false')
    try { if (this.#colors.matches(':popover-open')) this.#colors.hidePopover() } catch {}
    if (this.shadowRoot?.activeElement && this.#colors.contains(this.shadowRoot.activeElement)) this.focus({ preventScroll: true })
  }

  #colourKey(event: KeyboardEvent) {
    const entries = this.#buttons.colors
    const at = entries.indexOf(this.shadowRoot?.activeElement as HTMLButtonElement)
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.#closeColours(); return }
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault(); event.stopPropagation()
    entries[(at + step + entries.length) % entries.length].focus({ preventScroll: true })
  }

  #drawTools() {
    const target = this.#state.target
    const group = target && 'group' in target ? this.#layout.groups[target.group] : undefined
    const colourable = !!group && (group.kind === 'box' || group.kind === 'stack' || group.kind === 'post-it')
    const line = target && 'join' in target ? this.#layout.lines[target.join] : undefined
    const { line: lineButton, arrow, color, colors } = this.#buttons
    lineButton.setAttribute('aria-pressed', String(line ? !line.arrow : this.#state.mode === 'line'))
    arrow.setAttribute('aria-pressed', String(line ? line.arrow : this.#state.mode === 'arrow'))
    const worn = target && 'group' in target && group ? (target.box !== undefined ? group.boxes[target.box]?.color ?? group.color : group.color) : undefined
    color.disabled = !colourable
    if (!colourable) this.#closeColours()
    const swatch = color.querySelector<HTMLElement>('.chip')!
    if (worn) { swatch.style.setProperty('--chip', CHIPS[worn]); delete swatch.dataset.none } else { swatch.style.removeProperty('--chip'); swatch.dataset.none = '' }
    colors.forEach((entry, index) => entry.setAttribute('aria-checked', String(([null, ...DIAGRAM_COLORS][index] ?? undefined) === worn)))
    this.#buttons.delete.disabled = !target
    this.#buttons.wrap.setAttribute('aria-pressed', String(diagramWraps(this.#open)))
  }

  #lineTool(mode: 'line' | 'arrow') {
    const target = this.#state.target
    if (target && 'join' in target) {
      this.#commit(joinKind(this.#source, this.#layout, target, mode === 'arrow' ? '->' : '--'), { target }, word(mode === 'arrow' ? 'Made an arrow' : 'Made a line'))
      return
    }
    this.#setMode(this.#state.mode === mode ? 'choose' : mode)
  }

  #setMode(mode: Mode) {
    this.#state.mode = mode
    this.dataset.mode = mode
    this.#ghost.hidden = true
    this.#drawTools()
    if (this.shadowRoot?.activeElement !== this.#rename) this.focus({ preventScroll: true })
  }

  #rectOf(target: DiagramTarget, layout = this.#layout): Rect | null {
    if ('join' in target) return null
    const group = layout.groups[target.group]
    if (!group) return null
    if (target.box === undefined || group.kind !== 'stack') return { x: group.x, y: group.y, w: group.w, h: group.h }
    return { x: group.x, y: group.y + (group.name ? 1 : 0) + target.box, w: group.w, h: 1 }
  }

  #nameRect(target: DiagramTarget): Rect | null {
    const rect = this.#rectOf(target)
    if (!rect || 'join' in target) return rect
    const group = this.#layout.groups[target.group]
    if (group.kind === 'post-it') return { x: rect.x + 1, y: rect.y + 1, w: Math.max(1, rect.w - 2), h: 1 }
    return { ...rect, h: 1 }
  }

  #hit(x: number, y: number): DiagramTarget | null {
    const inside = (rect: Rect) => x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h
    const groups = this.#layout.groups
    const order = [...groups.keys()].sort((a, b) => Number(groups[b].kind !== 'post-it') - Number(groups[a].kind !== 'post-it') || b - a)
    for (const index of order) {
      const group = groups[index]
      if (!inside(group)) continue
      if (group.kind === 'stack') {
        const row = Math.floor(y - group.y) - (group.name ? 1 : 0)
        return row >= 0 && row < group.boxes.length ? { group: index, box: row } : { group: index }
      }
      return { group: index }
    }
    for (const [index, line] of this.#layout.lines.entries()) {
      for (const s of line.segments) {
        const near = s.x1 === s.x2
          ? Math.abs(x - s.x1) < NEAR_LINE && y >= Math.min(s.y1, s.y2) - NEAR_LINE && y <= Math.max(s.y1, s.y2) + NEAR_LINE
          : Math.abs(y - s.y1) < NEAR_LINE && x >= Math.min(s.x1, s.x2) - NEAR_LINE && x <= Math.max(s.x1, s.x2) + NEAR_LINE
        if (near) return { join: index }
      }
    }
    return null
  }

  #things(): DiagramTarget[] {
    const things: DiagramTarget[] = []
    for (const [index, group] of this.#layout.groups.entries()) {
      things.push({ group: index })
      if (group.kind === 'stack') group.boxes.forEach((_, box) => things.push({ group: index, box }))
    }
    this.#layout.lines.forEach((_, join) => things.push({ join }))
    return things
  }

  #drawChoice(layout = this.#layout) {
    const target = this.#state.active ? this.#state.target : null
    const rect = target ? this.#rectOf(target, layout) : null
    this.#place(this.#ring, rect)
    const group = target && 'group' in target && target.box === undefined ? layout.groups[target.group] : undefined
    const sizable = !!group && (group.kind === 'box' || group.kind === 'stack' || group.kind === 'post-it')
    this.#place(this.#grip, sizable ? rect : null)
    this.#grip.toggleAttribute('data-corner', group?.kind === 'post-it')
    if (this.#carrying) return
    this.#lines.replaceChildren()
    const join = target && 'join' in target ? layout.lines[target.join] : undefined
    if (join) this.#lines.append(this.#path(join.segments.map((s, i) => `${i ? '' : `M${s.x1},${s.y1} `}L${s.x2},${s.y2}`).join(' ')))
  }

  #place(element: HTMLElement, rect: Rect | null) {
    element.hidden = !rect
    if (rect) for (const [name, value] of Object.entries(rect)) element.style.setProperty(`--${name}`, String(value))
  }

  #path(d: string): SVGPathElement {
    const unit = this.#unit()
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', d.replace(/-?\d+(\.\d+)?/g, number => String(Number(number) * unit)))
    return path
  }

  #choose(target: DiagramTarget | null) {
    if (same(target, this.#state.target)) return
    this.#state.target = target
    this.#drawTools()
    this.#drawChoice()
    if (target) say(this.#describe(target))
  }

  #describe(target: DiagramTarget): string {
    if ('join' in target) {
      const join = this.#layout.joins[target.join]
      return join ? `${join.from} to ${join.to}, ${this.#layout.lines[target.join]?.arrow ? 'arrow' : 'line'}` : ''
    }
    const group = this.#layout.groups[target.group]
    if (!group) return ''
    return `${this.#nameOf(target) ?? word('Unnamed')}, ${word(target.box !== undefined ? 'item' : KIND_NAMES[group.kind])}`
  }

  #commit(source: string, next: Partial<Pick<State, 'target' | 'renaming' | 'mode'>> = {}, said = '', open = this.#open) {
    if (source === this.#source && open === this.#open) { Object.assign(this.#state, next); this.#drawTools(); this.#drawChoice(); return }
    Object.assign(this.#state, next, { active: true, keep: true, said })
    const block = `${open}\n${source}${source ? '\n' : ''}${this.#close}`
    this.dispatchEvent(new CustomEvent('aa-atom-change', { bubbles: true, composed: true, detail: { source: block } }))
    if (this.isConnected) { this.#state.keep = false; this.#state.said = ''; this.#drawing!.source = this.#source; this.#drawChoice() }
  }

  #leave(forward: boolean) {
    this.dispatchEvent(new CustomEvent('aa-atom-leave', { bubbles: true, composed: true, detail: { forward } }))
    if (this.matches(':focus')) this.dispatchEvent(new CustomEvent('aa-atom-leave', { bubbles: true, composed: true, detail: { forward: !forward } }))
  }

  #press({ point, target: pressed, event }: GridPress): GridGesture | null {
    if (!this.#editable()) return null
    event.preventDefault()
    event.stopPropagation()
    this.#activate()
    if (!this.#rename.hidden) {
      this.#finishRename(true)
      if (!this.isConnected) return null
    }
    const chosen = this.#state.target
    if (pressed?.closest('.grip') && chosen && 'group' in chosen) return this.#sizing(chosen.group)
    const hit = this.#hit(point.x, point.y)
    if (this.#state.mode !== 'choose') {
      if (hit && !('join' in hit) && referenceOf(this.#layout, hit)) return this.#joining(hit, this.#state.mode)
      this.#setMode('choose')
    }
    this.#choose(hit)
    if (!hit || !('group' in hit)) return null
    return { ...this.#moving(hit), onClick: () => this.#startRename(hit) }
  }

  #redrawing(write: (drag: { point: GridPoint; moved: GridPoint }) => string, target: DiagramTarget, said: string, attribute: string): GridGesture {
    let working = this.#source
    const settle = () => {
      this.removeAttribute(attribute)
      this.#drawing!.source = this.#source
      this.#size(this.#layout)
      this.#drawChoice()
    }
    return {
      onStart: () => this.setAttribute(attribute, ''),
      onMove: drag => {
        const next = write(drag)
        if (next === working) return
        working = next
        const layout = layoutDiagram(next)
        this.#drawing!.source = next
        this.#size(layout)
        this.#drawChoice(layout)
      },
      onDrop: () => {
        const written = working
        settle()
        this.#commit(written, { target }, said)
      },
      onCancel: settle,
    }
  }

  #moving(target: DiagramTarget & { group: number }): GridGesture {
    const group = this.#layout.groups[target.group]
    const drawing = this.#drawing!
    let working = this.#source
    let landing = { x: 0, y: 0 }, offset = { x: 0, y: 0 }
    let pieces: HTMLElement[] = []
    let lifted = true
    const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const carry = (settle: boolean) => {
      const unit = this.#unit()
      for (const element of pieces) {
        element.style.transition = settle && !reduced() ? `transform ${SETTLE}ms cubic-bezier(.2, 1, .1, 1)` : 'none'
        element.style.transform = `translate(${offset.x - landing.x * unit}px, ${offset.y - landing.y * unit}px)`
      }
    }
    const find = () => {
      const landed = drawing.diagram.groups[target.group] ?? group
      landing = { x: landed.x - group.x, y: landed.y - group.y }
      pieces = this.#piecesOf(landed)
      for (const element of pieces) { element.style.zIndex = '3'; element.toggleAttribute('data-carried', lifted) }
      carry(false)
    }
    const after = (then: () => void) => {
      const done = () => {
        drawing.drawn = undefined
        this.removeAttribute('data-moving')
        for (const element of pieces) { element.style.transition = ''; element.style.transform = ''; element.style.zIndex = ''; element.removeAttribute('data-carried') }
        pieces = []
        then()
      }
      if (reduced()) done(); else setTimeout(done, SETTLE)
    }
    const land = () => { lifted = false; for (const element of pieces) element.removeAttribute('data-carried') }
    return {
      onStart: () => {
        this.setAttribute('data-moving', '')
        drawing.drawn = find
        find()
      },
      onMove: ({ point, origin, moved }) => {
        const unit = this.#unit()
        offset = { x: Math.max(-group.x, point.x - origin.x) * unit, y: Math.max(-group.y, point.y - origin.y) * unit }
        const next = moved.x || moved.y ? moveGroup(this.#source, this.#layout, target.group, group.x + moved.x, group.y + moved.y) : this.#source
        if (next === working) { carry(false); return }
        working = next
        const layout = layoutDiagram(next)
        drawing.source = next
        this.#size(layout)
        this.#drawChoice(layout)
      },
      onDrop: () => {
        const written = working, unit = this.#unit()
        land()
        offset = { x: landing.x * unit, y: landing.y * unit }
        carry(true)
        after(() => {
          if (written === this.#source) { this.#drawChoice(); return }
          this.#commit(written, { target }, word('Moved {name}', { name: this.#nameOf(target) ?? '' }).trim())
        })
      },
      onCancel: () => {
        land()
        drawing.source = this.#source
        void drawing.updateComplete.then(() => {
          void pieces[0]?.getBoundingClientRect()
          offset = { x: 0, y: 0 }
          carry(true)
          after(() => { this.#size(this.#layout); this.#drawChoice() })
        })
      },
    }
  }

  #piecesOf(group: DiagramGroup): HTMLElement[] {
    const root = this.#drawing?.shadowRoot
    if (!root) return []
    const at = (element: HTMLElement, name: string) => parseFloat(element.style.getPropertyValue(`--${name}`))
    return [...root.querySelectorAll<HTMLElement>('.post-it, .label, .box, .day, .chart-name')].filter(element => {
      const x = at(element, 'x'), y = at(element, 'y')
      if (group.kind === 'post-it') return element.classList.contains('post-it') ? x === group.x && y === group.y : element.classList.contains('label') && x === group.x + 1 && y === group.y + 1
      return !element.classList.contains('post-it') && x >= group.x && x < group.x + group.w && y >= group.y && y < group.y + group.h
    })
  }

  #sizing(index: number): GridGesture {
    const group = this.#layout.groups[index]
    const drawing = this.#drawing!
    const corner = group.kind === 'post-it'
    const size = (point: GridPoint) => corner ? Math.max(point.x - group.x, point.y - group.y) : point.x - group.x
    const redrawing = this.#redrawing(
      ({ point }) => resizeGroup(this.#source, this.#layout, index, size(point)),
      { group: index },
      word('Sized {name}', { name: this.#nameOf({ group: index }) ?? '' }).trim(),
      'data-sizing',
    )
    let wanted: number | null = null
    const follow = () => {
      if (wanted === null) return
      const value = String(Math.max(1, wanted))
      for (const element of this.#piecesOf(drawing.diagram.groups[index] ?? group)) {
        if (element.classList.contains('label')) continue
        element.style.setProperty('--w', value)
        if (corner) element.style.setProperty('--h', value)
      }
      this.#grip.style.setProperty('--w', value)
      if (corner) this.#grip.style.setProperty('--h', value)
    }
    const stop = () => { drawing.drawn = undefined; wanted = null }
    return {
      ...redrawing,
      onStart: drag => { drawing.drawn = follow; redrawing.onStart?.(drag) },
      onMove: drag => { wanted = size(drag.point); redrawing.onMove?.(drag); follow() },
      onDrop: drag => {
        const landed = drawing.diagram.groups[index]
        const settle = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches && landed
        if (!settle) { stop(); redrawing.onDrop?.(drag); return }
        const pieces = this.#piecesOf(landed).filter(element => !element.classList.contains('label'))
        for (const element of pieces) { element.style.transition = `width ${SETTLE}ms cubic-bezier(.2, 1, .1, 1), height ${SETTLE}ms cubic-bezier(.2, 1, .1, 1)` }
        wanted = corner ? Math.max(landed.w, landed.h) : landed.w
        void pieces[0]?.getBoundingClientRect()
        follow()
        setTimeout(() => { stop(); redrawing.onDrop?.(drag) }, SETTLE)
      },
      onCancel: drag => { stop(); redrawing.onCancel?.(drag) },
    }
  }

  #joining(from: DiagramTarget, mode: 'line' | 'arrow'): GridGesture {
    const rect = this.#rectOf(from)!
    const start = { x: rect.x + rect.w / 2, y: rect.y + Math.min(rect.h, 1) / 2 }
    const name = referenceOf(this.#layout, from)!
    const over = (point: GridPoint) => {
      const hit = this.#hit(point.x, point.y)
      const end = hit && !('join' in hit) ? referenceOf(this.#layout, hit) : undefined
      return hit && end && end.toLowerCase() !== name.toLowerCase() ? hit : null
    }
    const clear = () => {
      this.#carrying = false
      this.removeAttribute('data-joining')
      this.#aim.hidden = true
      this.#drawChoice()
    }
    return {
      onStart: () => { this.#carrying = true; this.setAttribute('data-joining', '') },
      onMove: ({ point }) => {
        this.#lines.replaceChildren(this.#path(`M${start.x},${start.y} L${point.x},${point.y}`))
        const to = over(point)
        this.#place(this.#aim, to && this.#rectOf(to))
      },
      onDrop: ({ point }) => {
        clear()
        const to = over(point)
        if (!to) { this.#setMode('choose'); return }
        const end = referenceOf(this.#layout, to)!
        const source = addJoin(this.#source, name, end, mode === 'arrow' ? '->' : '--')
        const join = layoutDiagram(source).joins.length - 1
        this.#commit(source, { target: join >= 0 ? { join } : from, mode: 'choose' }, word('Joined {name} to {end}', { name, end }))
      },
      onCancel: clear,
      onClick: () => this.#choose(from),
      targets: () => this.#things().filter(thing => !('join' in thing) && over(this.#middleOf(thing))).map(thing => this.#middleOf(thing)),
      announce: (drag, phase) => {
        if (phase === 'start') return word('Joining {name}. Tab to the one to join it to, then Enter. Escape stops.', { name })
        if (phase === 'move') { const to = over(drag.point); return to ? this.#describe(to) : word('Nothing here') }
        return phase === 'cancel' ? word('Not joined') : undefined
      },
    }
  }

  #middleOf(target: DiagramTarget): GridPoint {
    const rect = this.#rectOf(target) ?? { x: 0, y: 0, w: 0, h: 0 }
    return { x: rect.x + rect.w / 2, y: rect.y + Math.min(rect.h, 1) / 2 }
  }

  #placing(kind: 'box' | 'post-it', { event }: GridPress): GridGesture | null {
    if (!this.#editable()) return null
    event.preventDefault()
    const done = () => { this.#carrying = false; this.#ghost.hidden = true }
    return {
      onStart: () => { this.#activate(); this.#carrying = true },
      onMove: ({ point, inside }) => this.#place(this.#ghost, inside ? { ...this.#spotAt(kind, point), ...SIZES[kind] } : null),
      onDrop: ({ point, inside }) => { done(); if (inside) this.#add(kind, this.#spotAt(kind, point)) },
      onCancel: done,
    }
  }

  #spotAt(kind: 'box' | 'post-it', point: GridPoint): GridPoint {
    const { w, h } = SIZES[kind]
    const x = Math.max(0, Math.round(point.x - w / 2))
    return { x: kind === 'post-it' ? Math.round(x / 4) * 4 : x, y: Math.max(0, kind === 'post-it' ? Math.round(point.y - h / 2) : Math.floor(point.y)) }
  }

  #freeSpot(kind: 'box' | 'post-it'): GridPoint {
    const { w, h } = SIZES[kind]
    const free = (x: number, y: number) => this.#layout.groups.every(group => x + w <= group.x || x >= group.x + group.w || y + h <= group.y || y >= group.y + group.h)
    const chosen = this.#state.target && 'group' in this.#state.target ? this.#layout.groups[this.#state.target.group] : undefined
    if (chosen) {
      const x = kind === 'post-it' ? Math.ceil((chosen.x + chosen.w + 2) / 4) * 4 : chosen.x + chosen.w + 2
      if (free(x, chosen.y)) return { x, y: chosen.y }
    }
    let y = this.#layout.rows ? this.#layout.rows + 1 : 0
    while (!free(0, y)) y++
    return { x: 0, y }
  }

  #add(kind: 'box' | 'post-it', at = this.#freeSpot(kind)) {
    if (!this.#editable()) return
    this.#activate()
    const name = freeName(this.#layout, word(kind === 'box' ? 'Item' : 'Note'))
    const source = addGroup(this.#source, this.#layout, kind, name, at.x, at.y)
    const index = layoutDiagram(source).groups.findIndex(group => (group.kind === 'box' ? group.boxes[0]?.text : group.name) === name)
    const target = index >= 0 ? { group: index } : null
    this.#commit(source, { target, renaming: target, mode: 'choose' }, word('Added {name}', { name }))
  }

  #squaresAt(event: MouseEvent): GridPoint {
    const box = this.#paper.getBoundingClientRect(), unit = this.#unit()
    return { x: (event.clientX - box.left + this.#paper.scrollLeft) / unit, y: (event.clientY - box.top) / unit }
  }

  #hover(event: PointerEvent) {
    if (this.#grid?.isDragging() || !this.#editable()) return
    const at = this.#squaresAt(event)
    const hit = this.#hit(at.x, at.y)
    this.toggleAttribute('data-over', !!hit && 'group' in hit)
  }

  #doubleClick(event: MouseEvent) {
    if (!this.#editable() || this.#state.mode !== 'choose') return
    event.preventDefault()
    const at = this.#squaresAt(event)
    const hit = this.#hit(at.x, at.y)
    if (hit && !('join' in hit)) { this.#startRename(hit); return }
    if (!hit) this.#add('box', { x: Math.floor(at.x), y: Math.floor(at.y) })
  }

  #nameOf(target: DiagramTarget): string | undefined {
    if ('join' in target) return undefined
    const group: DiagramGroup | undefined = this.#layout.groups[target.group]
    if (!group) return undefined
    if (target.box !== undefined && group.kind === 'stack') return group.boxes[target.box]?.text
    return group.kind === 'box' ? group.boxes[0]?.text : group.name
  }

  #startRename(target: DiagramTarget) {
    const rect = this.#nameRect(target)
    const name = this.#nameOf(target)
    const group = 'group' in target ? this.#layout.groups[target.group] : undefined
    if (!rect || name === undefined || !group || group.kind === 'month' || group.kind === 'grid' || group.kind === 'chart') { this.#state.renaming = null; return }
    this.#state.renaming = target
    this.#state.target = target
    this.#place(this.#rename, rect)
    this.#dress(rect)
    this.#rename.value = name
    this.#drawTools()
    this.#drawChoice()
    this.#rename.focus({ preventScroll: true })
    this.#rename.select()
  }

  #dress(rect: Rect) {
    const field = this.#rename
    for (const property of ['background-color', 'color', 'border-radius']) field.style.removeProperty(property)
    const unit = this.#unit(), paper = this.#paper.getBoundingClientRect()
    const x = paper.left + (rect.x + 0.5) * unit, y = paper.top + (rect.y + 0.5) * unit
    const under = [...(this.#drawing?.shadowRoot?.querySelectorAll<HTMLElement>('.box, .post-it') ?? [])].reverse().find(node => { const box = node.getBoundingClientRect(); return x >= box.left && x < box.right && y >= box.top && y < box.bottom })
    if (!under) return
    const style = getComputedStyle(under)
    field.style.backgroundColor = style.backgroundColor
    field.style.color = style.color
    if (under.matches('.box')) field.style.borderRadius = style.borderRadius
  }

  #finishRename(keep: boolean) {
    const target = this.#state.renaming
    const value = this.#rename.value
    this.#rename.hidden = true
    this.#state.renaming = null
    if (!target) return
    if (keep && value.trim() && value.trim() !== this.#nameOf(target)) this.#commit(renameTarget(this.#source, this.#layout, target, value), { target, renaming: null }, word('Named {name}', { name: value.trim() }))
    else this.focus({ preventScroll: true })
  }

  #colour(color: DiagramColor | null) {
    const target = this.#state.target
    if (target) this.#commit(colorTarget(this.#source, this.#layout, target, color), { target }, word(color ? COLOR_NAMES[color] : 'No colour'))
  }

  #wrap() {
    const wraps = !diagramWraps(this.#open)
    this.#commit(this.#source, {}, word(wraps ? 'Fits the width' : 'Keeps its layout'), diagramFenceWrapped(this.#open, wraps))
  }

  #ask() {
    const available = { available: false } as { available: boolean }
    this.dispatchEvent(new CustomEvent('aa-atom-prompt', { bubbles: true, composed: true, detail: available }))
    if (!available.available) { say(word('Asking AI is not set up here')); return }
    this.#asking?.close()
    this.#asking = openPrompt({
      place: () => { const board = this.getBoundingClientRect(), tools = this.#tools.getBoundingClientRect(), unit = this.#unit(); return new DOMRect(board.left, (tools.height ? tools.bottom : this.#paper.getBoundingClientRect().bottom) + 1, board.width, unit) },
      type: this,
      grow: height => { this.style.paddingBottom = height ? `${height + 1}px` : '' },
      placeholder: word('Ask AI or press space to speak'),
      about: () => this.#drawing ? [this.#drawing] : [],
      send: async (prompt, signal) => {
        const detail: { prompt: string; text: string; signal: AbortSignal; answer?: Promise<string> } = { prompt, text: this.#source, signal }
        this.dispatchEvent(new CustomEvent('aa-atom-prompt', { bubbles: true, composed: true, detail }))
        const answer = (await detail.answer)?.replace(/^\s*```[^\n]*\n|\n```\s*$/g, '').trim()
        if (!answer || !this.isConnected) throw new Error(word('Not answered'))
        this.#commit(answer, { target: null }, word('Drawn'))
      },
      close: sent => { this.#asking = null; if (!sent && this.isConnected) this.focus({ preventScroll: true }) },
    })
  }

  #delete() {
    const target = this.#state.target
    if (target) this.#commit(deleteTarget(this.#source, this.#layout, target), { target: null }, word('Deleted {name}', { name: this.#describe(target) }))
  }

  #key(event: KeyboardEvent) {
    const from = event.composedPath()[0]
    if (from === this.#rename) {
      event.stopPropagation()
      if (event.key === 'Enter') { event.preventDefault(); this.#finishRename(true) }
      else if (event.key === 'Escape') { event.preventDefault(); this.#finishRename(false) }
      return
    }
    const mod = isMac ? event.metaKey : event.ctrlKey
    if (mod && /^[zy]$/i.test(event.key)) return
    event.stopPropagation()
    if (from !== this || !this.#editable() || event.isComposing) return
    const target = this.#state.target
    const group = target && 'group' in target ? this.#layout.groups[target.group] : undefined
    const key = event.key.toLowerCase()
    if (event.key === 'Escape') {
      event.preventDefault()
      if (this.#state.mode !== 'choose') this.#setMode('choose')
      else if (target) this.#choose(null)
      else this.#leave(true)
      return
    }
    if (event.key === 'Tab' && !mod && !event.altKey) {
      const things = this.#things()
      const at = target ? things.findIndex(thing => same(thing, target)) : -1
      const next = at < 0 ? (event.shiftKey ? things.length - 1 : 0) : at + (event.shiftKey ? -1 : 1)
      if (next < 0 || next >= things.length) return
      event.preventDefault()
      this.#choose(things[next])
      return
    }
    if ((event.key === 'Backspace' || event.key === 'Delete') && target) { event.preventDefault(); this.#delete(); return }
    if ((event.key === 'Enter' || event.key === 'F2') && target && !('join' in target)) { event.preventDefault(); this.#startRename(target); return }
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number] | undefined>)[event.key]
    if (step && !mod) {
      event.preventDefault()
      if (!target) { this.#leave(step[0] + step[1] > 0); return }
      if (!group || !('group' in target)) return
      if (event.altKey) {
        const by = (group.kind === 'post-it' ? step[0] + step[1] : step[0]) * 4
        if (by) this.#commit(resizeGroup(this.#source, this.#layout, target.group, group.w + by), { target: { group: target.group } }, word('Sized {name}', { name: this.#nameOf(target) ?? '' }).trim())
        return
      }
      const by = event.shiftKey ? 4 : 1
      this.#commit(moveGroup(this.#source, this.#layout, target.group, Math.max(0, group.x + step[0] * by), Math.max(0, group.y + step[1] * by)), { target: { group: target.group } }, word('Moved {name}', { name: this.#nameOf(target) ?? '' }).trim())
      return
    }
    if (mod || event.altKey) return
    if (event.key === ' ' && !this.#state.renaming) { event.preventDefault(); this.#ask(); return }
    if (key === 'i' || key === 'n') { event.preventDefault(); this.#add(key === 'i' ? 'box' : 'post-it'); return }
    if (key === 'l' || key === 'a') {
      event.preventDefault()
      const mode = key === 'l' ? 'line' : 'arrow'
      if (target && !('join' in target) && referenceOf(this.#layout, target) && this.#grid) this.#grid.keyboard({ surface: this.#paper, from: this.#middleOf(target), gesture: this.#joining(target, mode) })
      else this.#lineTool(mode)
      return
    }
    if (key === 'v') { event.preventDefault(); this.#setMode('choose') }
  }
}

export function defineAaDiagramBoard(): string {
  const name = 'aa-diagram-board'
  if (typeof customElements !== 'undefined' && !customElements.get(name)) customElements.define(name, AaDiagramBoardElement)
  return name
}

declare global {
  interface HTMLElementTagNameMap {
    'aa-diagram-board': AaDiagramBoardElement
  }
}
