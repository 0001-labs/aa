import type { Editor } from './editor'
import type { Atom } from './atoms'
import type { Command } from './controls'
import { mentionQuery } from './comments'
import { avatar } from './comments-view'
import { iconElement } from './icons'
import { drawStyles } from './styles'
import { word } from './words'

const holdsMentions = (editor: Editor) => { const kind = editor.activeBlock()?.block.kind; return kind !== 'code' && kind !== 'table' }

type Answer<T> = readonly T[] | Promise<readonly T[]>
export type MentionChoice = {
  label: string; text?: string; detail?: string; kind?: 'person' | 'tag'; colour?: string; icon?: string
  renderAvatar?: () => HTMLElement; keywords?: readonly string[]
  children?(): Answer<MentionChoice>; empty?: string
}
export type MentionMenuOptions = { label?: string; limit?: number }
export type Mentions<T extends MentionChoice = MentionChoice> = {
  search(query: string): Answer<T>
  token?(choice: T): string
  match?(line: string, at: number): number
  draw?(element: HTMLElement, source: string): void | (() => void)
  label?: string
}
export type MentionField = HTMLElement & {
  value: string; readonly selectionStart: number | null; readonly selectionEnd: number | null
  setSelectionRange(start: number, end: number): void
}

const fold = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
const bare = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '')
const pieces = (text: string) => fold(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const digits = (text: string) => /^\d+$/.test(text)
const unpadded = (text: string) => text.replace(/^0+(?=\d)/, '')

function mentionScore(choice: MentionChoice, query: string): number {
  const typed = fold(query.trim()), key = bare(typed)
  if (!key) return typed ? Infinity : 0
  const label = fold(choice.label)
  if (label === typed || bare(label) === key) return 0
  if (label.startsWith(typed) || bare(label).startsWith(key)) return 1
  const starts = (piece: string) => piece.startsWith(key) || (digits(piece) && digits(key) && unpadded(piece).startsWith(unpadded(key)))
  if ([choice.label, ...(choice.keywords ?? [])].some(text => pieces(text).some(starts) || bare(fold(text)).startsWith(key))) return 2
  if (pieces(choice.detail ?? '').some(starts)) return 3
  if (key.length >= 3 && fold(choice.detail ?? '').includes(typed)) return 4
  return Infinity
}

export function rankMentions<T extends MentionChoice>(choices: readonly T[], query: string, limit = 8): T[] {
  return choices.map((choice, index) => ({ choice, index, score: mentionScore(choice, query) }))
    .filter(each => each.score < Infinity)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, limit).map(each => each.choice)
}

export const mentionAtom = (mentions: Mentions): Atom => ({
  name: 'mention', tag: true,
  match: (line, at) => mentions.match?.(line, at) ?? 0,
  draw(element, source) {
    element.classList.add('aa-mention')
    if (mentions.draw) return mentions.draw(element, source)
    element.textContent = source
  },
})

export const mentionCommand: Command = {
  id: 'mention', label: 'Mention', icon: 'mention', keywords: '@ person', enabled: holdsMentions,
  run(editor) {
    const { start, end } = editor.selection() ?? { start: editor.value.length, end: editor.value.length }
    editor.replace(start, end, start > 0 && !/\s/.test(editor.value[start - 1]) ? ' @' : '@')
  },
}

type Trigger = { start: number; end: number; query: string; owner: HTMLElement; rect(): DOMRect }
type Surface = { host: HTMLElement; events: readonly string[]; hold(menu: HTMLElement): void; find(): Trigger | null; insert(at: Trigger, text: string): void }

function attachMentions({ host, events, hold, find, insert }: Surface, mentions: Mentions): () => void {
  drawStyles(host)
  const doc = host.ownerDocument, view = doc.defaultView ?? window
  const menu = doc.createElement('div')
  menu.className = 'aa-ui aa-controls aa-menu ds-menu aa-mentions'
  menu.id = `aa-mentions-${crypto.randomUUID()}`
  menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', word(mentions.label ?? 'People to mention'))
  menu.hidden = true
  const popover = typeof menu.showPopover === 'function'
  if (popover) menu.popover = 'manual'
  hold(menu)

  let roots: readonly MentionChoice[] = [], shown: { choice: MentionChoice; depth: number }[] = [], active: MentionChoice | undefined
  const opened = new Map<MentionChoice, readonly MentionChoice[]>()
  let target: Trigger | null = null, owner: HTMLElement | null = null
  let asked = '', answersLater = false, pending = false, chooseFirst = false, request = 0
  let dismissed = '', composing = false
  const keyOf = (at: Trigger) => `${at.start}:${at.query}`
  const textOf = (choice: MentionChoice) => choice.text ?? mentions.token?.(choice) ?? `@${choice.label}`
  const same = (next: readonly MentionChoice[]) => next.length === roots.length && next.every((choice, index) => {
    const was = roots[index]
    return textOf(choice) === textOf(was) && choice.label === was.label && choice.detail === was.detail && choice.colour === was.colour
  })

  const release = () => { owner?.removeAttribute('aria-activedescendant'); owner?.removeAttribute('aria-controls'); owner = null }
  const hide = () => {
    pending = chooseFirst = false
    release()
    if (menu.hidden) return
    menu.hidden = true
    if (popover && menu.matches(':popover-open')) menu.hidePopover()
  }
  const close = () => { request++; asked = ''; target = null; hide() }

  const paint = () => {
    const rows = Array.from(menu.children) as HTMLElement[]
    rows.forEach((row, index) => { const current = shown[index].choice === active; row.toggleAttribute('data-highlighted', current); row.setAttribute('aria-selected', String(current)) })
    const current = rows.find(row => row.hasAttribute('data-highlighted'))
    owner?.setAttribute('aria-activedescendant', current?.id ?? '')
    current?.scrollIntoView?.({ block: 'nearest' })
  }
  const place = () => {
    if (!target || menu.hidden) return
    menu.style.maxHeight = ''
    const rect = target.rect(), box = menu.getBoundingClientRect()
    const width = view.visualViewport?.width ?? view.innerWidth, height = view.visualViewport?.height ?? view.innerHeight
    const gap = 4, margin = 8
    const below = height - rect.bottom - gap - margin, above = rect.top - gap - margin
    const under = box.height <= below || below >= above, tall = Math.min(box.height, Math.max(0, under ? below : above))
    if (tall < box.height) menu.style.maxHeight = `${tall}px`
    menu.style.left = `${Math.max(margin, Math.min(rect.left, width - box.width - margin))}px`
    menu.style.top = `${under ? rect.bottom + gap : rect.top - gap - tall}px`
    for (const words of menu.querySelectorAll<HTMLElement>('.aa-mention-label, .aa-mention-detail')) words.toggleAttribute('data-cut', words.scrollWidth > words.clientWidth + 0.5)
  }

  const choose = (choice: MentionChoice | undefined) => {
    const at = target
    close()
    if (!choice || !at) return
    insert(at, textOf(choice))
    const left = find()
    dismissed = left ? keyOf(left) : ''
    close()
  }
  const toggle = (choice: MentionChoice) => {
    active = choice
    if (opened.delete(choice)) { draw(); return }
    const show = (inside: readonly MentionChoice[]) => { if (!menu.hidden && shown.some(row => row.choice === choice)) { opened.set(choice, inside); draw() } }
    const inside = choice.children!()
    if ('then' in inside) void inside.then(show, () => show([]))
    else show(inside)
  }

  const row = ({ choice, depth }: { choice: MentionChoice; depth: number }, index: number) => {
    const button = doc.createElement('button'), inside = opened.get(choice)
    const detail = choice.detail ?? (inside?.length === 0 ? choice.empty : undefined)
    button.type = 'button'; button.className = 'ds-menu__item'; button.tabIndex = -1; button.id = `${menu.id}-${index}`
    button.setAttribute('role', 'option'); button.dataset.kind = choice.kind ?? 'text'
    if (depth) button.style.setProperty('--aa-mention-depth', String(depth))
    button.setAttribute('aria-label', detail ? `${choice.label}, ${detail}` : choice.label)
    if (choice.children) {
      button.setAttribute('aria-expanded', String(!!inside))
      const arrow = iconElement('chevron-down', doc); arrow.classList.add('aa-mention-toggle')
      arrow.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); toggle(choice) })
      button.append(arrow)
    }
    if (choice.icon) button.append(iconElement(choice.icon, doc))
    if (choice.kind === 'person') {
      const mark = choice.renderAvatar?.() ?? avatar({ id: choice.label, name: choice.label, colour: choice.colour })
      mark.classList.add('aa-comment-avatar')
      mark.setAttribute('aria-hidden', 'true')
      button.append(mark)
    }
    const label = doc.createElement('span'); label.className = 'aa-mention-label'; label.textContent = choice.label
    button.append(label)
    if (detail) {
      const more = doc.createElement('span'); more.className = 'aa-mention-detail'; more.textContent = detail
      button.append(more); button.title = `${choice.label} ${detail}`
    }
    button.addEventListener('pointerdown', event => event.preventDefault())
    button.addEventListener('pointermove', () => { if (active !== choice) { active = choice; paint() } })
    button.addEventListener('click', event => { event.preventDefault(); choose(choice) })
    return button
  }
  const flat = (choices: readonly MentionChoice[], depth = 0): typeof shown => choices.flatMap(choice => [{ choice, depth }, ...flat(opened.get(choice) ?? [], depth + 1)])
  const draw = () => {
    shown = flat(roots)
    menu.replaceChildren(...shown.map(row))
    place(); paint()
  }

  const show = (choices: readonly MentionChoice[]) => {
    const first = chooseFirst
    pending = chooseFirst = false
    if (first) return choose(choices[0])
    if (!choices.length || !target) return hide()
    if (owner !== target.owner) release()
    owner = target.owner
    owner.setAttribute('aria-controls', menu.id)
    const opening = menu.hidden
    if (opening) { menu.hidden = false; if (popover) menu.showPopover() }
    if (opening || !same(choices)) { roots = choices; opened.clear(); active = choices[0]; draw() }
    else { place(); paint() }
  }
  const refresh = () => {
    const found = composing ? null : find()
    if (!found) return close()
    const key = keyOf(found)
    if (key === dismissed) return close()
    dismissed = ''
    if (target && target.start !== found.start) hide()
    target = found
    if (key === asked && answersLater) return place()
    asked = key; chooseFirst = false
    const ask = ++request, answer = mentions.search(found.query)
    answersLater = pending = 'then' in answer
    if ('then' in answer) void answer.then(choices => { if (ask === request) show(choices) }, () => { if (ask === request) hide() })
    else show(answer)
  }

  const keys = (event: KeyboardEvent) => {
    if (menu.hidden || event.isComposing || event.altKey || event.metaKey || event.ctrlKey || !event.composedPath().includes(host)) return
    const at = shown.findIndex(row => row.choice === active), current = shown[at]
    const step = event.shiftKey ? 0 : event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step) { active = shown[(at + step + shown.length) % shown.length].choice; paint() }
    else if (event.key === 'ArrowRight' && !event.shiftKey && current?.choice.children && !opened.has(current.choice)) toggle(current.choice)
    else if (event.key === 'ArrowLeft' && !event.shiftKey && current && opened.has(current.choice)) toggle(current.choice)
    else if (event.key === 'ArrowLeft' && !event.shiftKey && current?.depth) { active = shown.slice(0, at).filter(row => row.depth < current.depth).at(-1)?.choice; paint() }
    else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) { if (pending) chooseFirst = true; else choose(active) }
    else if (event.key === 'Escape') { dismissed = target ? keyOf(target) : ''; close() }
    else return
    event.preventDefault(); event.stopImmediatePropagation()
  }
  const leave = (event: FocusEvent) => { const to = event.relatedTarget as Node | null; if (!menu.contains(to) && !host.contains(to)) close() }
  const listening = new AbortController(), { signal } = listening
  view.addEventListener('keydown', keys, { capture: true, signal })
  view.addEventListener('scroll', event => { if (event.target !== menu) place() }, { capture: true, passive: true, signal })
  view.addEventListener('resize', place, { signal })
  for (const name of events) host.addEventListener(name, refresh, { signal })
  host.addEventListener('focusout', leave, { signal })
  host.addEventListener('compositionstart', () => { composing = true; close() }, { signal })
  host.addEventListener('compositionend', () => { composing = false; refresh() }, { signal })
  if (host.contains(doc.activeElement)) refresh()
  return () => { listening.abort(); close(); menu.remove() }
}

export function createMentionMenu(editor: Editor, source: Mentions | (() => readonly MentionChoice[]), options: MentionMenuOptions = {}): () => void {
  const host = editor.element
  const mentions = typeof source === 'function' ? { search: (query: string) => rankMentions(source(), query, options.limit), label: options.label } : source
  return attachMentions({
    host, events: ['aa-change', 'aa-selectionchange'],
    hold: menu => (host.closest('dialog') ?? host.ownerDocument.body).append(menu),
    find() {
      const selection = editor.selection(), block = editor.activeBlock()
      if (editor.readOnly || !selection || selection.start !== selection.end || !block || !holdsMentions(editor)) return null
      const found = mentionQuery(editor.value.slice(block.start, selection.end), selection.end - block.start)
      if (!found) return null
      const start = block.start + found.start, end = selection.end, range = editor.rangeOf(start, end)
      if (!range || range.startContainer.parentElement?.closest('code, a, .aa-c')) return null
      return { start, end, query: found.query, owner: host.children[block.index] as HTMLElement, rect: () => (editor.rangeOf(start, end) ?? range).getBoundingClientRect() }
    },
    insert(at, text) {
      if (editor.readOnly || editor.value.slice(at.start, at.end) !== `@${at.query}`) return
      editor.replace(at.start, at.end, text)
      editor.selectRange(at.start + text.length)
    },
  }, mentions)
}

export function createFieldMentions(field: MentionField, mentions: Mentions): () => void {
  return attachMentions({
    host: field, events: ['input', 'keyup', 'pointerup'],
    hold: menu => field.after(menu),
    find() {
      const { value, selectionStart: caret, selectionEnd } = field
      const found = caret === null || caret !== selectionEnd ? null : mentionQuery(value, caret)
      return found && { ...found, end: caret!, owner: field, rect: () => field.getBoundingClientRect() }
    },
    insert(at, text) {
      const { value } = field, caret = at.start + text.length
      if (value.slice(at.start, at.end) !== `@${at.query}`) return
      const written = value.slice(0, at.start) + text + value.slice(at.end)
      field.value = written
      field.dispatchEvent(new Event('input', { bubbles: true }))
      const settle = () => { if (field.value === written) { field.focus({ preventScroll: true }); field.setSelectionRange(caret, caret) } }
      settle()
      field.ownerDocument.defaultView?.requestAnimationFrame(settle)
    },
  }, mentions)
}
