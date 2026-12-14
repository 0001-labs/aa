import type { Editor } from './editor'
import { mentionQuery } from './comments'
import { avatar } from './comments-view'
import { word } from './words'

export type MentionChoice = { label: string; text: string; detail?: string; kind?: 'person' | 'tag'; colour?: string; renderAvatar?: () => HTMLElement; keywords?: readonly string[] }
export type MentionMenuOptions = { label?: string; limit?: number }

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

export function createMentionMenu(editor: Editor, choices: () => readonly MentionChoice[], options: MentionMenuOptions = {}): () => void {
  const host = editor.element, doc = host.ownerDocument, view = doc.defaultView ?? window
  const menu = doc.createElement('div')
  menu.className = 'aa-controls aa-menu aa-mentions'
  menu.id = `aa-mentions-${crypto.randomUUID()}`
  menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', options.label ?? word('People to mention'))
  menu.hidden = true
  const popover = typeof menu.showPopover === 'function'
  if (popover) menu.popover = 'manual'
  ;(host.closest('dialog') ?? doc.body).append(menu)
  let shown: MentionChoice[] = [], active = 0, dismissed = '', composing = false
  let target: { start: number; end: number; source: string } | null = null, owner: HTMLElement | null = null
  const signature = () => `${editor.selection()?.end}:${editor.value}`
  const rows = () => Array.from(menu.children) as HTMLElement[]
  const paint = () => {
    rows().forEach((row, index) => { row.toggleAttribute('data-current', index === active); row.setAttribute('aria-selected', String(index === active)) })
    const current = rows()[active]
    owner?.setAttribute('aria-activedescendant', current?.id ?? '')
    current?.scrollIntoView?.({ block: 'nearest' })
  }
  const close = () => {
    target = null
    owner?.removeAttribute('aria-activedescendant'); owner?.removeAttribute('aria-controls'); owner = null
    if (menu.hidden) return
    menu.hidden = true
    if (popover && menu.matches(':popover-open')) menu.hidePopover()
  }
  const choose = (choice: MentionChoice | undefined) => {
    const at = target
    close()
    if (!choice || !at || editor.readOnly || editor.value.slice(at.start, at.end) !== at.source) return
    editor.replace(at.start, at.end, choice.text)
    editor.selectRange(at.start + choice.text.length)
  }
  const row = (choice: MentionChoice, index: number) => {
    const button = doc.createElement('button')
    button.type = 'button'; button.tabIndex = -1; button.id = `${menu.id}-${index}`
    button.setAttribute('role', 'option'); button.dataset.kind = choice.kind ?? 'text'
    button.setAttribute('aria-label', choice.detail ? `${choice.label}, ${choice.detail}` : choice.label)
    const label = doc.createElement('span'); label.className = 'aa-mention-label'; label.textContent = choice.label
    if (choice.kind === 'person') {
      const mark = choice.renderAvatar?.() ?? avatar({ id: choice.label, name: choice.label, colour: choice.colour })
      mark.classList.add('aa-comment-avatar')
      mark.setAttribute('aria-hidden', 'true')
      button.append(mark)
    }
    button.append(label)
    if (choice.detail) {
      const detail = doc.createElement('span'); detail.className = 'aa-mention-detail'; detail.textContent = choice.detail
      button.append(detail); button.title = `${choice.label} ${choice.detail}`
    }
    button.addEventListener('pointerdown', event => event.preventDefault())
    button.addEventListener('pointermove', () => { if (active !== index) { active = index; paint() } })
    button.addEventListener('click', event => { event.preventDefault(); choose(choice) })
    return button
  }
  const place = (range: Range) => {
    const rect = range.getBoundingClientRect(), box = menu.getBoundingClientRect()
    const width = view.visualViewport?.width ?? view.innerWidth, height = view.visualViewport?.height ?? view.innerHeight
    const gap = 4, margin = 8
    const below = rect.bottom + gap
    menu.style.left = `${Math.max(margin, Math.min(rect.left, width - box.width - margin))}px`
    menu.style.top = `${below + box.height <= height - margin ? below : Math.max(margin, rect.top - gap - box.height)}px`
    for (const detail of menu.querySelectorAll<HTMLElement>('.aa-mention-detail')) detail.toggleAttribute('data-cut', detail.scrollWidth > detail.clientWidth + 0.5)
  }
  const same = (next: readonly MentionChoice[]) => next.length === shown.length && next.every((choice, index) => choice.text === shown[index].text && choice.label === shown[index].label && choice.detail === shown[index].detail && choice.colour === shown[index].colour)
  const refresh = () => {
    const selection = editor.selection(), block = editor.activeBlock()
    if (composing || editor.readOnly || !selection || selection.start !== selection.end || !block ||
        block.block.kind === 'code' || block.block.kind === 'table' || signature() === dismissed) return close()
    const found = mentionQuery(editor.value.slice(block.start, selection.end), selection.end - block.start)
    if (!found) return close()
    const start = block.start + found.start, end = selection.end, range = editor.rangeOf(start, end)
    if (!range || range.startContainer.parentElement?.closest('code, a, .aa-c')) return close()
    const next = rankMentions(choices(), found.query, options.limit)
    if (!next.length) return close()
    const opening = menu.hidden
    if (opening || !same(next)) { shown = next; active = 0; menu.replaceChildren(...next.map(row)) }
    target = { start, end, source: editor.value.slice(start, end) }
    if (owner !== host.children[block.index]) { owner?.removeAttribute('aria-activedescendant'); owner?.removeAttribute('aria-controls') }
    owner = host.children[block.index] as HTMLElement
    owner.setAttribute('aria-controls', menu.id)
    if (opening) { menu.hidden = false; if (popover) menu.showPopover() }
    paint(); place(range)
  }
  const keys = (event: KeyboardEvent) => {
    if (menu.hidden || event.isComposing || event.altKey || event.metaKey || event.ctrlKey || !host.contains(event.target as Node)) return
    const step = event.shiftKey ? 0 : event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step) { active = (active + step + shown.length) % shown.length; paint() }
    else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) choose(shown[active])
    else if (event.key === 'Escape') { dismissed = signature(); close() }
    else return
    event.preventDefault(); event.stopImmediatePropagation()
  }
  const leave = (event: FocusEvent) => { if (!menu.contains(event.relatedTarget as Node | null) && !host.contains(event.relatedTarget as Node | null)) close() }
  const moved = () => { if (!menu.hidden) refresh() }
  const compositionStart = () => { composing = true; close() }
  const compositionEnd = () => { composing = false; refresh() }
  const listening = new AbortController(), { signal } = listening
  view.addEventListener('keydown', keys, { capture: true, signal })
  view.addEventListener('scroll', moved, { capture: true, passive: true, signal })
  view.addEventListener('resize', moved, { signal })
  host.addEventListener('aa-change', refresh, { signal })
  host.addEventListener('aa-selectionchange', refresh, { signal })
  host.addEventListener('focusout', leave, { signal })
  host.addEventListener('compositionstart', compositionStart, { signal })
  host.addEventListener('compositionend', compositionEnd, { signal })
  return () => { listening.abort(); close(); menu.remove() }
}
