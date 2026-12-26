import { aaLanguage, word } from './words'
import { moveElement, quoteOf, relocateElement } from './comment-anchors'

export type CommentPerson = { id: string; name: string; colour?: string }

export type CommentKind = 'element' | 'message'

export type CommentPlace = { x: number; y: number }

export type CommentRange = { from: number; to: number; quote: string; kind?: CommentKind; place?: CommentPlace }

export type CommentReaction = { emoji: string; count: number; reacted: boolean; names: readonly string[] }

export type CommentSuggestion = { text: string; replaces: string; appliedAt?: number }

export type Comment = {
  id: string
  author: CommentPerson
  body: string
  createdAt: number
  editedAt?: number
  parentCommentId?: string
  mentions?: readonly CommentPerson[]
  reactions?: readonly CommentReaction[]
  internal?: boolean
  suggestion?: CommentSuggestion
}

export const REACTION_EMOJIS = ['👍', '❤️', '😂', '🎉', '🙏', '👏', '😊', '🔥', '✅', '👀', '🤔', '💡', '🚀', '✨', '🙌', '💯'] as const

export type CommentThread = CommentRange & {
  orphaned?: boolean
  id: string
  comments: readonly Comment[]
  createdAt: number
  updatedAt: number
  resolvedAt?: number
  resolvedBy?: CommentPerson
  unread?: boolean
  canDelete?: boolean
}

export type AnchoredThread = CommentThread & { orphaned: boolean }

export type CommentMove = { id: string; from: number; to: number; quote: string; place?: CommentPlace }

export type CommentStore = {
  subscribe(receive: (threads: readonly CommentThread[]) => void): () => void
  me?: CommentPerson
  renderAvatar?(person: CommentPerson): HTMLElement
  colour?(person: CommentPerson): string
  add(range: CommentRange, body: string, mentions: readonly CommentPerson[], suggestion?: string): Promise<unknown>
  reply(threadId: string, body: string, mentions: readonly CommentPerson[], suggestion?: string): Promise<unknown>
  applied?(commentId: string): Promise<unknown>
  replyToComment?(threadId: string, commentId: string, body: string, mentions: readonly CommentPerson[]): Promise<unknown>
  canEditComment?(comment: Comment): boolean
  edit?(commentId: string, body: string): Promise<unknown>
  resolve(threadId: string, resolved: boolean): Promise<unknown>
  remove?(threadId: string): Promise<unknown>
  move?(moves: readonly CommentMove[]): Promise<unknown>
  seen?(threadId: string): Promise<unknown>
  react?(commentId: string, emoji: string): Promise<unknown>
  people?(query: string): readonly CommentPerson[] | Promise<readonly CommentPerson[]>
  panel?: HTMLElement
  tray?: HTMLElement
  anchors?: readonly CommentKind[]
}

export const suggestible = ({ from, to, quote, kind }: CommentRange) => kind !== 'message' && !!quote && to - from === quote.length

const RUN = 3_600_000

export const continues = (before: Comment | undefined, comment: Comment) => !!before && before.author.id === comment.author.id && !!before.internal === !!comment.internal && !comment.editedAt && comment.createdAt - before.createdAt < RUN

export type TextEdit = { start: number; end: number; text: string }

export function textChange(before: string, after: string, caret?: number): TextEdit {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let end = before.length, tail = after.length
  while (end > start && tail > start && before[end - 1] === after[tail - 1]) { end--; tail-- }
  const boundary = (at: number) => at === 0 || /\s/.test(before[at - 1])
  let slid = start, slidEnd = end, slidTail = tail
  while (!boundary(slid) && slid > 0 && before[slid - 1] === after[slidTail - 1] && before[slid - 1] === before[slidEnd - 1]) { slid--; slidEnd--; slidTail-- }
  if (slid < start && boundary(slid)) { start = slid; end = slidEnd; tail = slidTail }
  if (caret !== undefined) {
    const by = caret - tail, text = after.slice(start + by, caret)
    if (start + by >= 0 && end + by <= before.length && before.slice(0, start + by) + text + before.slice(end + by) === after) return { start: start + by, end: end + by, text }
  }
  return { start, end, text: after.slice(start, tail) }
}

export function mapRange(range: { from: number; to: number }, edit: TextEdit): { from: number; to: number } | null {
  const { start, end, text } = edit
  const delta = text.length - (end - start)
  let { from, to } = range
  if (end <= from) return { from: from + delta, to: to + delta }
  if (start === to && end === to) return { from, to: to + text.length }
  if (start >= to) return { from, to }
  if (start <= from && end >= to) return null
  if (start <= from) { from = start + text.length; to += delta }
  else if (end >= to) to = start
  else to += delta
  return from < to ? { from, to } : null
}

export function applyEdit<T extends CommentRange & { orphaned?: boolean }>(threads: readonly T[], edit: TextEdit, after: string, before = ''): (T & { orphaned: boolean })[] {
  return threads.map(thread => {
    if (thread.orphaned) return { ...thread, orphaned: true }
    if (thread.kind && !thread.quote) return { ...thread, orphaned: false }
    const mapped = thread.kind ? moveElement(thread, mapRange(thread, edit), edit, before, after) : mapRange(thread, edit)
    if (!mapped) return { ...thread, orphaned: true }
    return { ...thread, ...mapped, quote: thread.kind ? quoteOf(after, mapped.from, mapped.to) : after.slice(mapped.from, mapped.to), orphaned: false }
  })
}

export function relocate(thread: CommentRange, text: string): { from: number; to: number } | null {
  if (thread.kind === 'message' && !thread.quote) return { from: 0, to: 0 }
  if (thread.kind) return relocateElement(thread, text)
  if (!thread.quote) return null
  if (text.slice(thread.from, thread.to) === thread.quote) return { from: thread.from, to: thread.to }
  let best: number | null = null
  for (let at = text.indexOf(thread.quote); at >= 0; at = text.indexOf(thread.quote, at + 1)) {
    if (best === null || Math.abs(at - thread.from) < Math.abs(best - thread.from)) best = at
  }
  return best === null ? null : { from: best, to: best + thread.quote.length }
}

export function anchorThreads(threads: readonly CommentThread[], text: string): AnchoredThread[] {
  return threads.map(thread => {
    const placed = thread.orphaned ? null : relocate(thread, text)
    return placed ? { ...thread, ...placed, orphaned: false } : { ...thread, orphaned: true }
  })
}

export function movedThreads(stored: readonly CommentThread[], placed: readonly AnchoredThread[]): CommentMove[] {
  const before = new Map(stored.map(thread => [thread.id, thread]))
  return placed.filter(thread => {
    const was = before.get(thread.id)
    return !!was && !thread.orphaned && (was.from !== thread.from || was.to !== thread.to || was.quote !== thread.quote)
  }).map(({ id, from, to, quote }) => ({ id, from, to, quote }))
}

export function sortThreads<T extends AnchoredThread>(threads: readonly T[]): T[] {
  const rank = (thread: T) => (thread.resolvedAt ? 2 : 0) + (thread.orphaned ? 1 : 0)
  return [...threads].sort((a, b) => rank(a) - rank(b) || a.from - b.from || a.createdAt - b.createdAt)
}

export function threadsAt<T extends AnchoredThread>(threads: readonly T[], offset: number): T[] {
  return threads.filter(thread => !thread.kind && !thread.orphaned && !thread.resolvedAt && thread.from <= offset && offset <= thread.to)
}

export function countThreads(threads: readonly CommentThread[]): { open: number; resolved: number } {
  const resolved = threads.filter(thread => thread.resolvedAt).length
  return { open: threads.length - resolved, resolved }
}

export function commentsLabel(open: number, resolved: number): string {
  if (open <= 0 && resolved <= 0) return word('Comments')
  const words = word(open === 1 ? '{count} comment' : '{count} comments', { count: Math.max(0, open) })
  return resolved > 0 ? `${words} · ${word('{count} resolved', { count: resolved })}` : words
}

export function mentionsIn(body: string, people: readonly CommentPerson[]): CommentPerson[] {
  const found: CommentPerson[] = []
  const names = [...people].filter(person => person.name.trim()).sort((a, b) => b.name.length - a.name.length)
  let rest = body
  for (const person of names) {
    const token = `@${person.name.trim()}`
    if (!rest.includes(token)) continue
    found.push(person)
    rest = rest.split(token).join(' ')
  }
  return found
}

export function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')
  if (at < 0 || (at > 0 && !/\s/.test(before[at - 1]))) return null
  const query = before.slice(at + 1)
  if (/[\s[\]]/.test(query) || query.length > 40) return null
  return { start: at, query }
}

export function relativeTime(at: number, now = Date.now(), locale?: string): string {
  const language = locale ?? aaLanguage()
  const words = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  const seconds = Math.round((now - at) / 1000)
  if (seconds < 45) return words.format(0, 'second')
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return words.format(-minutes, 'minute')
  const hours = Math.round(minutes / 60)
  const then = new Date(at), today = new Date(now)
  const day = (date: Date) => Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000)
  const days = day(today) - day(then)
  if (hours < 24 && days === 0) return words.format(-hours, 'hour')
  if (days < 7) return words.format(-days, 'day')
  return then.toLocaleDateString(language.startsWith('en') ? locale : language, { day: 'numeric', month: 'short', ...(then.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) })
}

export function momentLabel(at: number, now = Date.now(), locale?: string): string {
  const relative = relativeTime(at, now, locale)
  const sameDay = new Date(at).toDateString() === new Date(now).toDateString()
  if (sameDay || now - at >= 7 * 86400000) return relative
  return `${relative} ${new Date(at).toLocaleTimeString(locale ?? aaLanguage(), { hour: 'numeric', minute: '2-digit' })}`
}

const IDEOGRAPHIC = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

export function initialOf(name: string): string {
  const trimmed = name.trim()
  if (IDEOGRAPHIC.test(trimmed)) return [...trimmed.split(/[\s　・]/)[0]].slice(0, 2).join('')
  return ([...trimmed][0] ?? '?').toLocaleUpperCase()
}

const INKS: readonly [string, string][] = [
  ['#237318', '#99ff73'],
  ['#4b44e6', '#b3aeff'],
  ['#a62d66', '#f5aad1'],
  ['#b02c2c', '#ff8f8f'],
  ['#8b5500', '#fec20d'],
  ['#67631f', '#d2cd72'],
]

export function personColour(person: CommentPerson): string {
  if (person.colour) return person.colour
  let hash = 0
  for (const char of person.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const [light, dark] = INKS[hash % INKS.length]
  return `light-dark(${light}, ${dark})`
}
