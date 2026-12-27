import { cardByWords } from '@0001-labs/design-system-1/ds1/1-root/grid-place'
import { watchLayout } from './selection'
import { anchorThreads, applyEdit, continues, countThreads, initialOf, mapRange, mentionQuery, mentionsIn, movedThreads, personColour, REACTION_EMOJIS, momentLabel, relocate, sortThreads, suggestible, textChange, threadsAt, type AnchoredThread, type Comment, type CommentKind, type CommentMove, type CommentPerson, type CommentRange, type CommentStore, type CommentSuggestion, type CommentThread } from './comments'
import type { Decoration } from './render'
import { iconElement, menuCell } from './icons'
import { aaLanguage, word } from './words'
import { drawStyles } from './styles'
import { quoteOf } from './comment-anchors'
import { createCommentsLayer, type CommentsLayer, type CommentsLayout } from './comments-layer'

export { mentionsIn, type Comment, type CommentPerson, type CommentStore, type CommentThread } from './comments'

export type CommentsViewOptions = {
  store: CommentStore
  value: () => string
  selection: () => { start: number; end: number } | null
  decorate: (ranges: readonly Decoration[]) => void
  replace?: (start: number, end: number, text: string) => void
  selectRange: (start: number, end?: number) => void
  readOnly: () => boolean
  root?: Element
  conversation?: boolean | 'rows'
  formatConversationDay?: (timestamp: number) => string
  showReply?: boolean
  layout?: CommentsLayout
}

export type CommentsView = {
  open(threadId: string): void
  start(kind?: CommentKind, at?: { x: number; y: number }): boolean
  close(): boolean
  changed(): void
  readonly threads: readonly AnchoredThread[]
  destroy(): void
}

const MOVE_DELAY = 800, MOMENT_TICK = 30_000

const iconButton = (english: string, name: string, action: () => void): HTMLButtonElement => {
  const label = word(english)
  const node = document.createElement('button')
  node.type = 'button'; node.className = 'ds-button ds-button--icon'; node.dataset.tooltip = label; node.setAttribute('aria-label', label)
  node.append(iconElement(name))
  node.addEventListener('click', event => { event.preventDefault(); action() })
  return node
}

const textButton = (label: string, action: () => void, className = ''): HTMLButtonElement => {
  const node = document.createElement('button')
  node.type = 'button'; node.className = `ds-button ds-button--secondary ${className}`.trim(); node.textContent = word(label)
  node.addEventListener('click', event => { event.preventDefault(); action() })
  return node
}

export const avatar = (person: CommentPerson): HTMLSpanElement => {
  const mark = document.createElement('span')
  mark.className = 'aa-ui aa-avatar ds-avatar'
  mark.textContent = initialOf(person.name)
  mark.style.setProperty('--aa-person', personColour(person))
  mark.setAttribute('aria-hidden', 'true')
  return mark
}

export function createCommentsView(host: HTMLElement, options: CommentsViewOptions): CommentsView {
  drawStyles(host)
  const listening = new AbortController(), { signal } = listening
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => Object.assign(host.ownerDocument.createElement(tag), { className })
  const { store } = options
  const personAvatar = (person: CommentPerson) => {
    const mark = store.renderAvatar?.(person) ?? avatar(person)
    mark.classList.add('aa-comment-avatar')
    return mark
  }
  const colourOf = (person: CommentPerson) => store.colour?.(person) ?? personColour(person)
  const doc = host.ownerDocument, view = doc.defaultView!
  const moments = new Map<HTMLTimeElement, number>()
  const showMoments = () => {
    if (doc.hidden) return
    for (const [time, at] of moments) {
      const label = momentLabel(at)
      if (!time.isConnected) moments.delete(time)
      else if (time.textContent !== label) time.textContent = label
    }
  }
  const ticking = view.setInterval(showMoments, MOMENT_TICK)
  doc.addEventListener('visibilitychange', showMoments, { signal })
  const root = options.root ?? host.closest('dialog') ?? doc.body
  const panel = store.panel ?? null
  const conversation = !!(options.conversation && panel)
  const rows = conversation && options.conversation === 'rows'
  const branches = new Set<string>()
  let stored: readonly CommentThread[] = []
  let placed: AnchoredThread[] = []
  let lastValue = options.value()
  let openId: string | null = null
  let dismissed: string | null = null
  let draft: CommentRange | null = null
  let awaiting: CommentRange | null = null
  let destroyed = false
  let frame = 0
  let moveTimer: ReturnType<typeof setTimeout> | undefined
  let pendingMoves = new Map<string, CommentMove>()
  let popover: HTMLElement | null = null
  let menu: HTMLElement | null = null
  const errors = new Map<string, string>()
  const busy = new Set<string>()
  const drafts = new Map<string, string>()
  const wordings = new Map<string, string>()
  let applying: { id: string; from: number; text: string } | null = null
  let editing: string | null = null
  let confirming: string | null = null
  let filter: 'open' | 'resolved' = 'open'
  const shown = (thread: AnchoredThread) => !panel || (filter === 'resolved' ? !!thread.resolvedAt : !thread.resolvedAt)

  let layer: CommentsLayer | null = null
  let showResolved = false
  const takes = (kind: CommentKind) => !!options.layout && !panel && !!store.anchors?.includes(kind)
  const square = () => 20 * (parseFloat(getComputedStyle(host).getPropertyValue('--aa-sf')) || 1)

  const canWrite = () => !!store.me && !options.readOnly()
  const openThread = () => placed.find(thread => thread.id === openId) ?? null

  const decorate = () => {
    const ranges: Decoration[] = []
    for (const thread of placed) {
      if (thread.kind || thread.orphaned || !shown(thread)) continue
      const classes = ['aa-comment', thread.id === openId ? 'aa-comment--open' : '', thread.unread ? 'aa-comment--unread' : '', thread.resolvedAt ? 'aa-comment--resolved' : ''].filter(Boolean).join(' ')
      ranges.push({ from: thread.from, to: thread.to, className: classes, attributes: { 'data-comment': thread.id } })
    }
    if (draft && !draft.kind) ranges.push({ from: draft.from, to: draft.to, className: 'aa-comment aa-comment--open aa-comment--draft', attributes: { 'data-comment': 'draft' } })
    options.decorate(ranges)
    drawLayer()
  }

  const marked = (thread: AnchoredThread) => thread.kind || thread.orphaned
  const carded = (thread: AnchoredThread) => marked(thread) || takes('message')
  const drawLayer = () => {
    if (!layer) return
    const open = placed.filter(thread => carded(thread) && !thread.resolvedAt)
    const resolved = store.tray && showResolved ? placed.filter(thread => marked(thread) && thread.resolvedAt) : []
    const drafted = draft?.kind ? [{ ...draft, id: 'draft' }] : []
    layer.draw([...open, ...resolved, ...drafted], draft ? 'draft' : openId, canWrite() && !!store.move)
    const count = placed.filter(thread => marked(thread) && thread.resolvedAt).length
    resolvedToggle.hidden = !count
    resolvedToggle.textContent = word('{count} resolved', { count })
    resolvedToggle.setAttribute('aria-expanded', String(showResolved))
    if (store.tray && store.tray.lastElementChild !== resolvedToggle) store.tray.append(resolvedToggle)
    store.tray?.toggleAttribute('data-empty', !store.tray.querySelector('.aa-comment-mark') && !count)
  }
  const wordingOf = ({ replaces, text }: CommentSuggestion) => {
    const line = el('span', 'aa-comment-wording')
    line.append(Object.assign(el('del', ''), { textContent: replaces }), Object.assign(el('ins', ''), { textContent: text }))
    return line
  }
  const whoOf = (comment: Comment) => {
    const who = el('span', 'aa-comment-who'), time = el('time', 'aa-comment-time')
    time.dateTime = new Date(comment.createdAt).toISOString()
    time.title = new Date(comment.createdAt).toLocaleString(aaLanguage())
    time.textContent = momentLabel(comment.createdAt)
    moments.set(time, comment.createdAt)
    who.style.setProperty('--aa-person', colourOf(comment.author))
    who.append(Object.assign(el('span', 'aa-comment-author'), { textContent: comment.author.name }), time)
    if (comment.editedAt) who.append(Object.assign(el('span', 'aa-comment-time'), { textContent: word('Edited') }))
    if (comment.internal) who.append(Object.assign(el('span', 'aa-comment-internal'), { textContent: word('Internal') }))
    return who
  }
  const lineIn = (entry: HTMLElement, comment: Comment, before: Comment | undefined, headed = false) => {
    const line = el('span', 'aa-comment-line'), words = el('span', 'aa-comment-words'), follows = continues(before, comment)
    entry.classList.add('aa-comment-entry--line')
    entry.style.setProperty('--aa-person', colourOf(comment.author))
    entry.toggleAttribute('data-follows', follows)
    if (!follows) line.append(personAvatar(comment.author))
    line.append(words)
    if (!follows && !headed) entry.append(whoOf(comment))
    entry.append(line)
    return { line, words }
  }
  const markComment = (comment: Comment, before: Comment | undefined): HTMLElement => {
    const entry = el('span', 'aa-comment-entry'), { words } = lineIn(entry, comment, before)
    if (comment.body) {
      const body = el('span', 'aa-comment-body')
      body.append(...mentionPieces(comment.body, comment.mentions ?? []))
      words.append(body)
    }
    if (comment.suggestion) words.append(wordingOf(comment.suggestion))
    return entry
  }
  const drawMark = (id: string, button: HTMLElement) => {
    const thread = placed.find(each => each.id === id), first = thread?.comments[0]
    if (!thread || !first) {
      button.setAttribute('aria-label', word('Add a comment'))
      button.replaceChildren(...(store.me ? [personAvatar(store.me)] : []))
      return
    }
    button.replaceChildren(...thread.comments.map((comment, index) => markComment(comment, thread.comments[index - 1])))
    if (thread.orphaned && thread.quote) {
      const quote = el('span', 'aa-thread-quote')
      quote.textContent = word('“{quote}” is no longer in the text', { quote: thread.quote.replace(/\s+/g, ' ').slice(0, 80) })
      button.prepend(quote)
    }
    button.setAttribute('aria-label', thread.comments.map(comment => [`${comment.author.name}:`, comment.body, comment.suggestion && `${comment.suggestion.replaces} → ${comment.suggestion.text}`].filter(Boolean).join(' ')).join('\n'))
  }
  const lookOf = (id: string) => {
    const thread = placed.find(each => each.id === id), first = thread?.comments[0]
    return JSON.stringify(first ? [thread.comments.map(comment => [comment.author, comment.body, comment.mentions, comment.internal, comment.suggestion, comment.createdAt, comment.editedAt]), thread.orphaned && thread.quote] : [store.me?.id ?? ''])
  }

  const rectsOf = (id: string): DOMRect[] => layer?.rectsOf(id).length && placed.find(thread => thread.id === id)?.kind !== undefined || id === 'draft' && draft?.kind ? layer!.rectsOf(id) : Array.from(host.querySelectorAll<HTMLElement>('[data-comment]')).filter(span => (span.getAttribute('data-comment') ?? '').split(' ').includes(id)).flatMap(span => Array.from(span.getClientRects()))

  const queueMoves = (moves: readonly CommentMove[]) => {
    if (!store.move || !moves.length) return
    for (const move of moves) pendingMoves.set(move.id, move)
    clearTimeout(moveTimer)
    moveTimer = setTimeout(() => {
      const sending = [...pendingMoves.values()]
      pendingMoves = new Map()
      stored = stored.map(thread => { const move = sending.find(each => each.id === thread.id); return move ? { ...thread, ...move } : thread })
      void Promise.resolve(store.move!(sending)).catch(() => {})
    }, MOVE_DELAY)
  }

  const receive = (threads: readonly CommentThread[]) => {
    if (destroyed) return
    const known = new Map(stored.map(thread => [thread.id, thread])), here = new Map(options.value() === lastValue ? placed.map(thread => [thread.id, thread]) : [])
    for (const { id, from, to, quote } of threads) { const was = known.get(id); if (was && (was.from !== from || was.to !== to || was.quote !== quote)) pendingMoves.delete(id) }
    stored = threads
    lastValue = options.value()
    placed = anchorThreads(threads, lastValue).map(thread => {
      const was = known.get(thread.id), now = here.get(thread.id), next = threads.find(each => each.id === thread.id)!
      return was && now && !now.orphaned && was.from === next.from && was.to === next.to && was.quote === next.quote ? { ...thread, from: now.from, to: now.to, quote: now.quote, orphaned: false } : thread
    })
    if (conversation) openId = placed[0]?.id ?? null
    if (openId && !placed.some(thread => thread.id === openId)) openId = null
    if (awaiting) {
      const arrived = placed.find(thread => thread.from === awaiting!.from && thread.to === awaiting!.to && thread.kind === awaiting!.kind && !thread.resolvedAt && !known.has(thread.id))
      if (arrived) { awaiting = null; draft = null; openId = arrived.kind === 'message' ? null : arrived.id; void store.seen?.(arrived.id) }
    }
    queueMoves(movedThreads(stored, placed))
    decorate()
    render()
  }

  const changed = () => {
    if (destroyed) return
    const value = options.value()
    if (value === lastValue) { drawLayer(); return }
    const was = lastValue, edit = textChange(was, value)
    lastValue = value
    const applied = applying
    placed = applyEdit(placed, edit, value, was).map(thread => {
      if (thread.id === applied?.id) return { ...thread, from: applied.from, to: applied.from + applied.text.length, quote: applied.text, orphaned: false }
      if (!thread.orphaned) return thread
      const kept = stored.find(each => each.id === thread.id)
      const found = kept && !kept.orphaned && relocate(kept, value)
      return found ? { ...thread, ...found, quote: kept!.kind ? quoteOf(value, found.from, found.to) : kept!.quote, orphaned: false } : thread
    })
    if (draft) { const { orphaned, ...mapped } = applyEdit([draft], edit, value, was)[0]; draft = orphaned ? null : mapped; if (!draft) closeDraft() }
    queueMoves(movedThreads(stored, placed))
    decorate()
    render()
  }

  const moved = () => {
    if (destroyed) return
    const selection = options.selection()
    if (!selection) return
    if (selection.start !== selection.end) return
    const active = threadsAt(placed, selection.start)
    const here = active.length || panel ? active : placed.filter(thread => !thread.kind && !thread.orphaned && thread.from <= selection.start && selection.start <= thread.to)
    if (!here.length) { dismissed = null; if (openId && !panel && !draft) { openId = null; decorate(); render() }; return }
    if (openId && here.some(thread => thread.id === openId)) return
    if (here[0].id === dismissed) return
    open(here[0].id)
  }
  const onSelectionChange = () => moved()
  const onPress = (event: Event) => {
    const target = event.target as HTMLElement | null
    const span = target?.closest?.('[data-comment]') as HTMLElement | null
    if (!span || !host.contains(span)) return
    const id = (span.getAttribute('data-comment') ?? '').split(' ').find(each => each !== 'draft')
    if (id) open(id)
  }
  host.addEventListener('aa-selectionchange', onSelectionChange, { signal })
  host.addEventListener('aa-change', changed, { signal })
  host.addEventListener('click', onPress, { signal })

  const open = (id: string) => {
    const thread = placed.find(each => each.id === id)
    if (!thread) return
    if (panel) filter = thread.resolvedAt ? 'resolved' : 'open'
    if (draft) { draft = null; drafts.delete('draft') }
    openId = id
    dismissed = null
    editing = null; confirming = null
    if (thread.unread) void Promise.resolve(store.seen?.(id)).catch(() => {})
    decorate()
    render()
    if (panel) popover?.querySelector<HTMLElement>(`[data-thread="${id}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  const closeDraft = () => { draft = null; drafts.delete('draft'); wordings.delete('draft'); awaiting = null }

  const close = (): boolean => {
    const was = !!openId || !!draft
    if (openId) dismissed = openId
    const about = openThread() ?? draft, back = about?.kind ? undefined : about?.to
    openId = null
    closeDraft()
    editing = null; confirming = null
    hideMenu(); hidePicker()
    decorate()
    render()
    if (was && back !== undefined && !host.contains(doc.activeElement)) options.selectRange(back)
    return was
  }

  const draftOf = (kind?: CommentKind, at?: { x: number; y: number }): CommentRange | null => {
    if (kind && !takes(kind)) return null
    const value = options.value(), selection = options.selection()
    if (kind === 'message') {
      if (at) return layer!.spot(at.x, at.y)
      const block = options.layout!.chosen(true)
      return { from: block?.from ?? 0, to: block?.to ?? 0, quote: block ? quoteOf(value, block.from, block.to) : '', kind }
    }
    const element = takes('element') ? options.layout!.chosen(kind === 'element' || !selection || selection.start === selection.end) : null
    if (element) return { ...element, quote: quoteOf(value, element.from, element.to), kind: 'element' }
    if (!selection || selection.start === selection.end) return null
    const from = Math.min(selection.start, selection.end), to = Math.max(selection.start, selection.end)
    return { from, to, quote: value.slice(from, to) }
  }

  const start = (kind?: CommentKind, at?: { x: number; y: number }): boolean => {
    if (!canWrite()) return false
    const next = draftOf(kind, at)
    if (!next || (next.kind !== 'message' && !next.quote.trim())) return false
    openId = null
    draft = next
    editing = null; confirming = null
    decorate()
    render()
    popover?.querySelector<HTMLTextAreaElement>('textarea')?.focus()
    return true
  }

  const refused = (key: string, error: unknown) => {
    errors.set(key, error instanceof Error && error.message ? error.message : word('Not saved'))
    render()
    setTimeout(() => { if (errors.get(key)) { errors.delete(key); render() } }, 4000)
  }
  const write = async (key: string, action: () => Promise<unknown> | unknown, then?: () => void) => {
    if (busy.has(key)) return
    busy.add(key); render()
    try { await action(); then?.() } catch (error) { refused(key, error) } finally { busy.delete(key); render() }
  }

  const people = new Map<string, CommentPerson>()
  const suggested = (key: string) => {
    const range = key === 'draft' ? draft : placed.find(thread => thread.id === key), wording = wordings.get(key)
    return wording?.trim() && range && wording !== range.quote ? wording : undefined
  }
  const sendable = (key: string, body: string) => canWrite() && !!(body.trim() || suggested(key))
  const send = (key: string, body: string, branch?: { threadId: string; commentId: string }) => {
    const words = body.trim(), suggestion = suggested(key)
    if (!sendable(key, body)) return
    const mentions = mentionsIn(words, [...people.values()])
    if (key === 'draft') {
      if (!draft) return
      const range = draft
      awaiting = range
      void write(key, () => store.add(range, words, mentions, suggestion), () => { drafts.delete('draft'); wordings.delete('draft'); draft = null; decorate(); render() }).then(() => { if (errors.has('draft')) awaiting = null })
    } else {
      const action = branch && store.replyToComment
        ? () => store.replyToComment!(branch.threadId, branch.commentId, words, mentions)
        : () => store.reply(key, words, mentions, suggestion)
      void write(key, action, () => { drafts.delete(key); wordings.delete(key); render() })
    }
  }

  const current = (thread: AnchoredThread, { replaces }: CommentSuggestion) => !thread.orphaned && suggestible(thread) && thread.quote === replaces
  const apply = (threadId: string, comment: Comment) => {
    const thread = openThread(), suggestion = comment.suggestion
    if (!suggestion || !thread || thread.id !== threadId || !canWrite() || !options.replace || !current(thread, suggestion)) return
    const { from, to } = thread
    applying = { id: threadId, from, text: suggestion.text }
    try { options.replace(from, to, suggestion.text); changed() } finally { applying = null }
    void write(`apply:${comment.id}`, () => store.applied!(comment.id), () => { if (!panel) close() })
  }

  const hideMenu = () => { menu?.remove(); menu = null }
  let menuChoices: CommentPerson[] = []
  let menuActive = 0
  let menuField: HTMLTextAreaElement | null = null
  let menuQuery: { start: number; query: string } | null = null
  let menuRequest = 0
  const choose = (person: CommentPerson) => {
    if (!menuField || !menuQuery) return
    people.set(person.id, person)
    const field = menuField, { start } = menuQuery
    const caret = field.selectionStart ?? field.value.length
    field.value = `${field.value.slice(0, start)}@${person.name} ${field.value.slice(caret)}`
    const at = start + person.name.length + 2
    field.setSelectionRange(at, at)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    hideMenu()
    field.focus()
  }
  const paintMenu = () => {
    if (!menu) return
    menu.replaceChildren(...menuChoices.map((person, index) => {
      const row = doc.createElement('button')
      row.type = 'button'; row.setAttribute('role', 'option'); row.className = 'note-menu-row ds-menu__item'
      row.setAttribute('aria-selected', String(index === menuActive))
      row.toggleAttribute('data-highlighted', index === menuActive)
      const name = doc.createElement('span'); name.textContent = person.name
      row.append(personAvatar(person), name)
      row.addEventListener('pointerdown', event => event.preventDefault())
      row.addEventListener('click', () => choose(person))
      return row
    }))
    if (!menuChoices.length) { const empty = doc.createElement('span'); empty.className = 'ds-menu__label'; empty.textContent = word('Nobody to mention'); menu.append(empty) }
  }
  const placeMenu = () => {
    if (!menu || !menuField) return
    const rect = menuField.getBoundingClientRect(), square = 20 * (parseFloat(getComputedStyle(host).getPropertyValue('--aa-sf')) || 1)
    const height = Math.max(1, Math.min(menuChoices.length, 8)) * square
    const under = rect.bottom + square / 2
    menu.style.left = `${Math.max(0, Math.min(rect.left, view.innerWidth - 4 * square))}px`
    menu.style.top = `${under + height <= view.innerHeight ? under : Math.max(0, rect.top - square / 2 - height)}px`
  }
  const askPeople = (field: HTMLTextAreaElement) => {
    if (!store.people) return
    const found = mentionQuery(field.value, field.selectionStart ?? field.value.length)
    if (!found) { hideMenu(); return }
    menuField = field; menuQuery = found
    const request = ++menuRequest
    void Promise.resolve(store.people(found.query)).then(list => {
      if (destroyed || request !== menuRequest || !menuField || menuField !== field) return
      menuChoices = list.slice(0, 8)
      for (const person of menuChoices) people.set(person.id, person)
      if (!menu) {
        menu = doc.createElement('div')
        menu.className = 'aa-ui aa-controls aa-menu ds-menu aa-comments-people'
        menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', word('People to mention'))
        root.append(menu)
      }
      menuActive = Math.min(menuActive, Math.max(0, menuChoices.length - 1))
      paintMenu(); placeMenu()
    }).catch(() => hideMenu())
  }
  const menuKeys = (event: KeyboardEvent): boolean => {
    if (!menu) return false
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); menuActive = (menuActive + (event.key === 'ArrowDown' ? 1 : menuChoices.length - 1)) % Math.max(1, menuChoices.length); paintMenu(); return true }
    if ((event.key === 'Enter' || event.key === 'Tab') && menuChoices.length) { event.preventDefault(); choose(menuChoices[menuActive]); return true }
    if (event.key === 'Escape') { event.preventDefault(); hideMenu(); return true }
    return false
  }

  const mentionPieces = (text: string, mentioned: readonly CommentPerson[]): (string | HTMLElement)[] => {
    const names = mentioned.filter(person => person.name.trim()).sort((a, b) => b.name.length - a.name.length)
    const pattern = names.length ? new RegExp(names.map(person => `@${person.name.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).join('|'), 'g') : null
    if (!pattern) return [text]
    const pieces: (string | HTMLElement)[] = []
    let last = 0
    for (const match of text.matchAll(pattern)) {
      pieces.push(text.slice(last, match.index))
      const mention = el('span', 'aa-comment-mention'); mention.textContent = match[0]
      const person = names.find(each => `@${each.name.trim()}` === match[0])
      if (person) mention.style.setProperty('--aa-person', colourOf(person))
      pieces.push(mention)
      last = match.index + match[0].length
    }
    pieces.push(text.slice(last))
    return pieces
  }

  const grow = (field: HTMLTextAreaElement) => { field.style.height = '0px'; const height = field.scrollHeight; field.style.height = height ? `${height}px` : '' }

  const composer = (key: string, placeholder: string, branch?: { threadId: string; commentId: string }): HTMLElement => {
    const form = el('form', 'aa-composer')
    form.setAttribute('aria-label', placeholder)
    form.dataset.composer = key
    if (store.me && !rows) form.append(personAvatar(store.me))
    const field = doc.createElement('textarea')
    field.className = 'ds-input ds-input--line'; field.rows = 1; field.placeholder = placeholder; field.setAttribute('aria-label', placeholder)
    field.value = drafts.get(key) ?? ''
    const wrap = el('span', 'aa-composer-field')
    const backdrop = el('span', 'aa-composer-backdrop'); backdrop.setAttribute('aria-hidden', 'true')
    wrap.append(backdrop, field)
    const paint = () => {
      const named = field.value.includes('@') ? mentionsIn(field.value, [...people.values()]) : []
      field.toggleAttribute('data-mentions', named.length > 0)
      if (named.length) backdrop.replaceChildren(...mentionPieces(field.value, named), '\u200b')
      else backdrop.replaceChildren()
    }
    paint()
    field.disabled = busy.has(key)
    field.addEventListener('input', () => { drafts.set(key, field.value); ready(); paint(); grow(field); askPeople(field) })
    field.addEventListener('keydown', event => {
      if (menuKeys(event)) return
      if (event.key === 'Backspace' && !event.isComposing && field.selectionStart === field.selectionEnd) {
        const caret = field.selectionStart ?? 0, before = field.value.slice(0, caret)
        const person = mentionsIn(field.value, [...people.values()]).find(each => before.endsWith(`@${each.name.trim()}`) || before.endsWith(`@${each.name.trim()} `))
        if (person) {
          event.preventDefault()
          const start = before.lastIndexOf(`@${person.name.trim()}`)
          field.setRangeText('', start, caret, 'end')
          field.dispatchEvent(new Event('input', { bubbles: true }))
          return
        }
      }
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(key, field.value, branch) }
      if (event.key === 'Escape') { event.preventDefault(); close() }
    })
    field.addEventListener('blur', () => setTimeout(() => { if (menuField === field && !menu?.contains(doc.activeElement)) hideMenu() }, 120))
    const post = iconButton(key === 'draft' ? 'Comment' : 'Reply', 'send', () => send(key, field.value, branch))
    post.classList.add('aa-composer-send')
    const ready = () => { post.disabled = busy.has(key) || !sendable(key, field.value) }
    ready()
    form.append(wrap, post)
    const range = key === 'draft' ? draft : branch ? null : placed.find(thread => thread.id === key)
    if (store.applied && options.replace && range && suggestible(range)) {
      const wording = wordings.get(key)
      const suggest = textButton('Suggest', () => {
        if (wordings.has(key)) wordings.delete(key); else wordings.set(key, range.quote)
        render()
        const next = popover?.querySelector<HTMLTextAreaElement>(`[data-composer="${key}"] ${wordings.has(key) ? '[data-wording]' : 'textarea'}`)
        next?.focus()
        if (next?.dataset.wording !== undefined) next.select()
      }, 'aa-composer-suggest')
      suggest.setAttribute('aria-pressed', String(wording !== undefined))
      post.before(suggest)
      if (wording !== undefined) {
        const words = doc.createElement('textarea')
        words.className = 'aa-composer-wording ds-input ds-input--line'; words.rows = 1; words.value = wording; words.dataset.wording = ''
        words.setAttribute('aria-label', word('Suggested wording'))
        words.disabled = busy.has(key)
        words.addEventListener('input', () => { wordings.set(key, words.value); ready(); grow(words) })
        words.addEventListener('keydown', event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(key, field.value, branch) }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); wordings.delete(key); render() }
        })
        form.append(words)
        view.requestAnimationFrame(() => grow(words))
      }
    }
    form.addEventListener('submit', event => { event.preventDefault(); send(key, field.value, branch) })
    view.requestAnimationFrame(() => grow(field))
    return form
  }

  const commentRow = (thread: AnchoredThread, comment: Comment, before?: Comment, headed = false): HTMLElement => {
    const row = doc.createElement('div')
    row.className = comment.internal ? 'aa-comment-entry aa-comment-entry--internal' : 'aa-comment-entry'
    const inline = conversation ? null : lineIn(row, comment, before, headed)
    const own = !!store.me && comment.author.id === store.me.id
    const message = inline?.words ?? el('div', rows ? 'aa-conversation-message' : 'aa-conversation-bubble')
    const actions = el(conversation ? 'div' : 'span', conversation ? 'aa-conversation-actions' : 'aa-comment-controls')
    if (conversation) {
      row.toggleAttribute('data-own', own)
      if (!rows && !own) row.append(personAvatar(comment.author))
      row.append(message)
      const meta = el('div', 'aa-comment-meta')
      if (rows || !own) {
        const name = el('span', 'aa-comment-author'); name.textContent = comment.author.name
        const time = el('time', 'aa-comment-time'); time.dateTime = new Date(comment.createdAt).toISOString()
        const timeLabel = rows ? new Date(comment.createdAt).toLocaleTimeString(aaLanguage(), { hour: 'numeric', minute: '2-digit' }) : momentLabel(comment.createdAt)
        time.textContent = `${timeLabel}${editing === comment.id ? ` · ${word('Editing')}` : comment.editedAt ? ` · ${word('Edited')}` : ''}`
        time.title = new Date(comment.createdAt).toLocaleString(aaLanguage())
        meta.append(name, time)
      }
      if (comment.internal) meta.append(Object.assign(el('span', 'aa-comment-internal'), { textContent: word('Internal') }))
      if (meta.childElementCount) message.append(meta)
    }
    const canEdit = own && !!store.edit && canWrite() && (conversation || !thread.resolvedAt) && (store.canEditComment?.(comment) ?? true)
    if (canEdit && editing !== comment.id) actions.append(textButton('Edit', () => { editing = comment.id; drafts.set(`edit:${comment.id}`, comment.body); render(); popover?.querySelector<HTMLTextAreaElement>(`[data-edit="${comment.id}"]`)?.focus() }, 'aa-comment-edit'))
    if (canEdit && editing === comment.id) {
      const field = doc.createElement('textarea')
      field.className = 'aa-comment-body aa-comment-editing ds-input ds-input--line'; field.setAttribute('aria-label', word('Edit comment')); field.dataset.edit = comment.id
      field.value = drafts.get(`edit:${comment.id}`) ?? comment.body
      field.rows = Math.max(1, field.value.split('\n').length)
      const save = () => { const words = field.value.trim(); if (!words) return; void write(`edit:${comment.id}`, () => store.edit!(comment.id, words), () => { editing = null; drafts.delete(`edit:${comment.id}`) }) }
      field.addEventListener('input', () => { drafts.set(`edit:${comment.id}`, field.value); grow(field) })
      field.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); save() }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); editing = null; drafts.delete(`edit:${comment.id}`); render() }
      })
      message.append(field)
      view.requestAnimationFrame(() => grow(field))
    } else if (comment.body) {
      const body = el('p', 'aa-comment-body')
      body.append(...mentionPieces(comment.body, comment.mentions ?? []))
      message.append(body)
    }
    if (comment.suggestion) {
      const { suggestion } = comment
      message.append(wordingOf(suggestion))
      const line = el('div', 'aa-comment-apply')
      if (suggestion.appliedAt) line.textContent = word('Applied')
      else if (!current(thread, suggestion)) line.textContent = word('The words have changed since')
      else if (canWrite() && !thread.resolvedAt && store.applied && options.replace) {
        const button = textButton('Apply', () => apply(thread.id, comment))
        button.disabled = busy.has(`apply:${comment.id}`)
        line.append(button)
      }
      if (line.childNodes.length) message.append(line)
    }
    const canReact = !!store.react && canWrite() && (conversation || !thread.resolvedAt)
    if (comment.reactions?.length || canReact) {
      const line = el('div', 'aa-comment-reactions')
      for (const reaction of comment.reactions ?? []) {
        const chip = doc.createElement('button')
        chip.type = 'button'; chip.className = 'aa-reaction ds-button'
        chip.setAttribute('aria-pressed', String(reaction.reacted))
        chip.setAttribute('aria-label', `${reaction.emoji} ${reaction.count}${reaction.names.length ? `, from ${reaction.names.join(', ')}` : ''}${reaction.reacted ? ', you too' : ''}`)
        chip.title = [...reaction.names, ...(reaction.reacted ? ['You'] : [])].join(', ')
        chip.append(Object.assign(doc.createElement('span'), { className: 'aa-reaction-emoji', textContent: reaction.emoji }), Object.assign(doc.createElement('span'), { className: 'aa-reaction-count', textContent: String(reaction.count) }))
        chip.disabled = !canReact
        chip.addEventListener('click', event => { event.preventDefault(); void write(`react:${comment.id}`, () => store.react!(comment.id, reaction.emoji)) })
        line.append(chip)
      }
      if (canReact) {
        const more = iconButton('Add reaction', 'plus', () => openPicker(more, comment.id))
        more.classList.add('aa-reaction-add')
        more.setAttribute('aria-haspopup', 'menu')
        more.setAttribute('aria-expanded', 'false')
        actions.append(more)
      }
      if (line.childElementCount) (inline?.words ?? row).append(line)
    }
    if (actions.childElementCount) (inline?.line ?? message).append(actions)
    const error = errors.get(`edit:${comment.id}`) ?? errors.get(`apply:${comment.id}`) ?? errors.get(`react:${comment.id}`)
    if (error) { const line = doc.createElement('p'); line.className = 'aa-comments-error'; line.setAttribute('role', 'alert'); line.textContent = error; (inline?.words ?? row).append(line) }
    return row
  }

  let picker: HTMLElement | null = null
  let pickerTrigger: HTMLElement | null = null
  const hidePicker = () => {
    picker?.remove()
    picker = null
    pickerTrigger?.setAttribute('aria-expanded', 'false')
    pickerTrigger = null
  }
  const openPicker = (button: HTMLElement, commentId: string) => {
    hidePicker()
    pickerTrigger = button
    button.setAttribute('aria-expanded', 'true')
    picker = doc.createElement('div')
    picker.className = 'aa-ui aa-controls aa-menu ds-context ds-context--bar aa-reaction-picker'
    picker.setAttribute('role', 'menu'); picker.setAttribute('aria-label', 'Reactions')
    picker.append(...REACTION_EMOJIS.map(emoji => menuCell(doc, word('React with {emoji}', { emoji }), emoji, () => { hidePicker(); void write(`react:${commentId}`, () => store.react!(commentId, emoji)) })))
    picker.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hidePicker(); button.focus() } })
    root.append(picker)
    placePicker()
    picker.querySelector<HTMLButtonElement>('button')?.focus()
  }
  const placePicker = () => {
    if (!picker || !pickerTrigger) return
    const button = pickerTrigger, rect = button.getBoundingClientRect(), square = 20 * (parseFloat(getComputedStyle(host).getPropertyValue('--aa-sf')) || 1)
    const width = 8 * square, height = 2 * square, gap = 4 * square / 20
    const frame = button.closest('.aa-comments')?.getBoundingClientRect()
    const from = Math.max(0, frame?.left ?? 0), to = Math.min(view.innerWidth, frame?.right ?? view.innerWidth)
    const beside = rect.right + gap + width <= to ? rect.right + gap : rect.left - gap - width >= from ? rect.left - gap - width : null
    picker.style.left = `${beside ?? Math.max(from, Math.min(rect.left, to - width))}px`
    picker.style.top = `${beside !== null ? Math.max(0, Math.min(rect.top, view.innerHeight - height)) : rect.bottom + gap + height <= view.innerHeight ? rect.bottom + gap : Math.max(0, rect.top - gap - height)}px`
  }

  const conversationRows = (article: HTMLElement, thread: AnchoredThread) => {
    const parents = new Set(thread.comments.filter(comment => !comment.parentCommentId).map(comment => comment.id))
    const replies = new Map<string, Comment[]>()
    for (const comment of thread.comments) {
      const parent = comment.parentCommentId
      if (!parent || !parents.has(parent)) continue
      const children = replies.get(parent) ?? []
      children.push(comment)
      replies.set(parent, children)
    }
    let day = ''
    for (const comment of thread.comments) {
      if (comment.parentCommentId && parents.has(comment.parentCommentId)) continue
      const date = new Date(comment.createdAt)
      const nextDay = date.toDateString()
      if (day !== nextDay) {
        const divider = el('time', 'aa-conversation-day')
        divider.dateTime = date.toISOString()
        divider.textContent = options.formatConversationDay?.(comment.createdAt) ?? date.toLocaleDateString(aaLanguage(), { dateStyle: 'medium' })
        article.append(divider)
        day = nextDay
      }
      article.append(commentRow(thread, comment))
      const children = replies.get(comment.id) ?? []
      const writable = !comment.parentCommentId && canWrite() && !!store.replyToComment
      if (!children.length && !writable) continue
      const branch = el('section', 'aa-conversation-branch')
      const key = `reply:${comment.id}`
      const expanded = branches.has(key)
      const label = children.length === 1 ? word('1 reply') : children.length ? word('{count} replies', { count: String(children.length) }) : word('Reply in thread')
      const trigger = textButton(label, () => {
        if (expanded) branches.delete(key)
        else branches.add(key)
        render()
        const next = popover?.querySelector<HTMLElement>(`[data-branch="${comment.id}"]`)
        if (!expanded && writable) next?.querySelector('textarea')?.focus()
        else next?.querySelector('button')?.focus()
      }, 'aa-conversation-replies')
      trigger.setAttribute('aria-expanded', String(expanded))
      branch.dataset.branch = comment.id
      branch.toggleAttribute('data-has-replies', children.length > 0)
      branch.append(trigger)
      if (expanded) {
        const messages = el('div', 'aa-conversation-branch-messages')
        for (const reply of children) messages.append(commentRow(thread, reply))
        if (writable) messages.append(composer(key, word('Reply'), { threadId: thread.id, commentId: comment.id }))
        const error = errors.get(key)
        if (error) {
          const notice = el('p', 'aa-comments-error')
          notice.setAttribute('role', 'alert')
          notice.textContent = error
          messages.append(notice)
        }
        branch.append(messages)
      }
      article.append(branch)
    }
  }

  const threadElement = (thread: AnchoredThread, expanded: boolean): HTMLElement => {
    const article = el('article', 'aa-thread')
    article.dataset.thread = thread.id
    article.toggleAttribute('data-open', expanded)
    article.toggleAttribute('data-resolved', !conversation && !!thread.resolvedAt)
    article.toggleAttribute('data-orphaned', thread.orphaned)
    article.toggleAttribute('data-unread', !!thread.unread)
    const named = !!panel || (thread.orphaned && !!thread.quote)
    if (!conversation) {
      const head = doc.createElement(panel ? 'button' : 'div')
      head.className = 'aa-thread-head'
      if (head instanceof HTMLButtonElement) { head.type = 'button'; head.setAttribute('aria-expanded', String(expanded)); head.addEventListener('click', () => { if (expanded) { openId = null; decorate(); render() } else { open(thread.id); options.selectRange(thread.from, thread.to) } }) }
      if (named) {
        const quote = el('span', 'aa-thread-quote')
        quote.textContent = thread.orphaned ? word('“{quote}” is no longer in the text', { quote: thread.quote }) : thread.quote.replace(/\s+/g, ' ')
        quote.title = thread.quote
        head.append(quote)
      }
      if (!expanded) { const count = doc.createElement('span'); count.className = 'aa-thread-count'; count.textContent = String(thread.comments.length); head.append(count) }
      article.append(head)
      if (!expanded) return article
      const actions = el('div', 'aa-thread-actions')
      const openOnes = thread.kind ? [] : sortThreads(placed).filter(each => !each.kind && !each.orphaned && !each.resolvedAt)
      const at = openOnes.findIndex(each => each.id === thread.id)
      if (!panel && openOnes.length > 1 && at >= 0) {
        const step = (by: number) => { const next = openOnes[(at + by + openOnes.length) % openOnes.length]; options.selectRange(next.from); open(next.id) }
        actions.append(iconButton('Previous comment', 'chevron-up', () => step(-1)), iconButton('Next comment', 'chevron-down', () => step(1)))
      }
      if (canWrite()) {
        if (thread.resolvedAt) actions.append(textButton('Reopen', () => void write(`resolve:${thread.id}`, () => store.resolve(thread.id, false)), 'aa-thread-reopen'))
        else actions.append(iconButton('Resolve', 'check', () => void write(`resolve:${thread.id}`, () => store.resolve(thread.id, true), () => { if (!panel) close() })))
        if (store.remove && thread.canDelete) {
          const remove = confirming === thread.id
            ? textButton('Delete?', () => void write(`remove:${thread.id}`, () => store.remove!(thread.id), () => { confirming = null; if (openId === thread.id) openId = null }), 'ds-button--danger')
            : iconButton('Delete thread', 'delete', () => { confirming = thread.id; render() })
          actions.append(remove)
        }
      }
      if (!named && thread.comments.length) head.append(whoOf(thread.comments[0]))
      head.append(actions)
    }
    if (rows) conversationRows(article, thread)
    else for (const [index, comment] of thread.comments.entries()) article.append(commentRow(thread, comment, thread.comments[index - 1], !named && !index))
    const error = errors.get(`resolve:${thread.id}`) ?? errors.get(`remove:${thread.id}`) ?? errors.get(thread.id)
    if (error) { const line = doc.createElement('p'); line.className = 'aa-comments-error'; line.setAttribute('role', 'alert'); line.textContent = error; article.append(line) }
    if (!conversation && thread.resolvedAt) {
      const note = el('p', 'aa-thread-resolved')
      note.textContent = thread.resolvedBy ? word('Resolved by {name}.', { name: thread.resolvedBy.name }) : word('Resolved.')
      article.append(note)
    } else if (canWrite() && options.showReply !== false) article.append(composer(thread.id, word('Reply')))
    return article
  }

  const draftElement = (): HTMLElement => {
    const article = el('article', 'aa-thread')
    article.dataset.thread = 'draft'
    article.setAttribute('data-open', '')
    const field = composer('draft', word(draft!.kind === 'message' ? 'Write a message' : 'Add a comment'))
    if (panel) {
      const head = el('div', 'aa-thread-head')
      const quote = el('span', 'aa-thread-quote'); quote.textContent = draft!.quote.replace(/\s+/g, ' ')
      head.append(quote)
      article.append(head, field)
    } else article.append(field)
    const error = errors.get('draft')
    if (error) { const line = doc.createElement('p'); line.className = 'aa-comments-error'; line.setAttribute('role', 'alert'); line.textContent = error; article.append(line) }
    return article
  }

  const ensurePopover = () => {
    if (popover) return popover
    popover = panel ?? doc.createElement('div')
    popover.classList.add('aa-ui', 'aa-comments')
    popover.dataset.mode = panel ? 'panel' : 'popover'
    popover.setAttribute('role', panel ? 'region' : 'dialog')
    popover.setAttribute('aria-label', word('Comments'))
    popover.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu && !picker && !editing) { event.preventDefault(); close() } })
    if (!panel) root.append(popover)
    return popover
  }

  const render = () => {
    if (destroyed) return
    const tree = popover?.getRootNode() as Document | ShadowRoot | undefined
    const active = tree?.activeElement ?? doc.activeElement
    const focused = popover?.contains(active) ? active as HTMLElement : null
    const focusedKey = focused?.closest<HTMLElement>('[data-thread]')?.dataset.thread, focusedField = focused instanceof HTMLTextAreaElement ? { start: focused.selectionStart, end: focused.selectionEnd, edit: focused.dataset.edit, wording: focused.dataset.wording !== undefined, composer: focused.closest('form')?.dataset.composer } : null
    if (conversation) {
      const thread = openThread()
      ensurePopover().replaceChildren(...(thread ? [threadElement(thread, true)] : []))
    } else if (panel) {
      const element = ensurePopover()
      const counts = countThreads(placed)
      const tabs = el('div', 'aa-comments-tabs ds-tabs')
      tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', word('Comments'))
      for (const [key, label, count] of [['open', 'Open', counts.open], ['resolved', 'Resolved', counts.resolved]] as const) {
        const tab = doc.createElement('button')
        tab.type = 'button'; tab.className = 'ds-button'; tab.setAttribute('role', 'tab'); tab.dataset.tab = key
        tab.setAttribute('aria-selected', String(filter === key)); tab.tabIndex = filter === key ? 0 : -1
        tab.append(word(label), Object.assign(doc.createElement('span'), { className: 'aa-comments-tab-count', textContent: ` ${count}` }))
        tab.addEventListener('click', () => { if (filter === key) return; filter = key; if (openId && !shown(openThread()!)) openId = null; decorate(); render() })
        tab.addEventListener('keydown', event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); const other = tabs.querySelector<HTMLButtonElement>(`[data-tab="${key === 'open' ? 'resolved' : 'open'}"]`); other?.click(); render(); popover?.querySelector<HTMLButtonElement>(`[data-tab="${key === 'open' ? 'resolved' : 'open'}"]`)?.focus() } })
        tabs.append(tab)
      }
      const sorted = sortThreads(placed).filter(shown)
      const children: HTMLElement[] = [tabs]
      if (draft && filter === 'open') children.push(draftElement())
      for (const thread of sorted) children.push(threadElement(thread, thread.id === openId))
      if (!sorted.length && !(draft && filter === 'open')) { const empty = doc.createElement('p'); empty.className = 'aa-comments-empty'; empty.textContent = word(filter === 'resolved' ? 'Nothing resolved yet.' : canWrite() ? 'Select words and press Comment to start a thread.' : 'No comments yet.'); children.push(empty) }
      element.replaceChildren(...children)
    } else {
      const thread = openThread()
      if (!thread && !draft) { layer?.cover(null); popover?.remove(); popover = null; hideMenu(); return }
      const element = ensurePopover()
      element.replaceChildren(draft ? draftElement() : threadElement(thread!, true))
      place()
    }
    if (focusedKey) {
      const again = popover?.querySelector<HTMLTextAreaElement>(focusedField?.edit ? `[data-edit="${focusedField.edit}"]` : focusedField?.composer ? `[data-composer="${focusedField.composer}"] ${focusedField.wording ? '[data-wording]' : 'textarea'}` : `[data-thread="${focusedKey}"] .aa-composer textarea`)
      if (again && focusedField) { again.focus({ preventScroll: true }); try { again.setSelectionRange(focusedField.start, focusedField.end) } catch {} }
    }
  }

  const place = () => {
    frame = 0
    if (!popover || panel) return
    const id = draft ? 'draft' : openId
    const rects = id ? rectsOf(id) : []
    const square = 20 * (parseFloat(getComputedStyle(host).getPropertyValue('--aa-sf')) || 1)
    const card = draft || !id ? null : layer?.cardOf(id)?.querySelector('.aa-comment-line')?.getBoundingClientRect()
    const room = card ? Math.max(13, Math.floor((view.innerWidth - card.left) / square)) : Math.floor(view.innerWidth / square - 1)
    const width = Math.min(16, room) * square
    popover.style.width = `${width}px`
    popover.toggleAttribute('data-beside', !!card)
    popover.toggleAttribute('data-over', !!card && !!layer?.cardOf(id!)?.hasAttribute('data-over'))
    if (!card) layer?.cover(null)
    else {
      const drop = (popover.querySelector('.aa-comment-line') ?? popover).getBoundingClientRect().top - popover.getBoundingClientRect().top + popover.scrollTop
      popover.style.left = `${Math.max(0, Math.min(card.left - square / 2, view.innerWidth - width))}px`
      popover.style.top = `${Math.max(square / 2, Math.min(card.top - drop, view.innerHeight - square / 2 - popover.offsetHeight))}px`
      layer!.cover(popover.getBoundingClientRect())
      return
    }
    const now = host.getBoundingClientRect(), first = (host.querySelector('.aa-block') ?? host).getBoundingClientRect()
    const words = rects.length ? { left: Math.min(...rects.map(rect => rect.left)), top: Math.min(...rects.map(rect => rect.top)), bottom: Math.max(...rects.map(rect => rect.bottom)), width: 0 } : { left: now.left, top: now.top, bottom: now.top, width: 0 }
    const spot = cardByWords(words, { width, height: popover.offsetHeight }, { left: square / 2, top: square / 2, width: view.innerWidth - square, height: view.innerHeight - square }, first, square)
    popover.style.left = `${spot.left}px`
    popover.style.top = `${spot.top}px`
  }
  const schedule = () => { if (!frame && popover && !panel) frame = view.requestAnimationFrame(place) }
  const stopWatching = watchLayout(view, host, schedule)
  const outside = (event: Event) => {
    if (!popover || !(event.target instanceof Node)) return
    const inside = (element: HTMLElement | null) => !!element && event.composedPath().some(node => node instanceof Node && element.contains(node))
    if (picker && !inside(picker)) hidePicker()
    if (panel) return
    const onWords = event.composedPath().some(node => node instanceof Element && node.hasAttribute('data-comment') && (host.contains(node) || !!layer?.holds(node)))
    if (inside(popover) || inside(menu) || inside(picker) || onWords) return
    close()
  }
  doc.addEventListener('pointerdown', outside, { capture: true, signal })
  view.addEventListener('resize', () => { if (picker) view.requestAnimationFrame(() => { if (pickerTrigger?.isConnected) { place(); placePicker() } else hidePicker() }) }, { signal })

  const resolvedToggle = textButton('Resolved', () => { showResolved = !showResolved; drawLayer() }, 'aa-comments-resolved')
  if (options.layout && !panel && store.anchors) {
    if (store.tray) drawStyles(store.tray)
    layer = createCommentsLayer({
      host, root, tray: store.tray, layout: options.layout, value: options.value, unit: square, open, draw: drawMark, look: lookOf,
      move: store.move && ((id, range) => {
        placed = placed.map(thread => thread.id === id ? { ...thread, ...range, orphaned: false } : thread)
        stored = stored.map(thread => thread.id === id ? { ...thread, ...range, orphaned: false } : thread)
        decorate()
        void Promise.resolve(store.move!([{ id, from: range.from, to: range.to, quote: range.quote, place: range.place }])).catch(error => refused(id, error))
      }),
    })
  }

  const stop = store.subscribe(receive)

  return {
    open, start, close, changed,
    get threads() { return placed },
    destroy() {
      listening.abort()
      destroyed = true
      stop()
      clearTimeout(moveTimer)
      view.clearInterval(ticking)
      moments.clear()
      if (frame) view.cancelAnimationFrame(frame)
      stopWatching()
      layer?.destroy()
      resolvedToggle.remove()
      hideMenu(); hidePicker()
      if (panel) { panel.replaceChildren(); panel.classList.remove('aa-ui', 'aa-comments') } else popover?.remove()
      popover = null
      options.decorate([])
    },
  }
}
