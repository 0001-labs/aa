import type { Block } from './markdown'
import type { Pos } from './document'

export type Snapshot = { blocks: Block[]; anchor: Pos; focus: Pos }

export type ChangeKind = 'type' | 'delete' | 'edit'

let step: object | null = null
export function oneStep(change: () => void, as: object = {}) {
  const outer = step
  step ??= as
  try { change() } finally { step = outer }
}

export class History {
  private past: Snapshot[] = []
  private future: Snapshot[] = []
  private lastKind: ChangeKind | null = null
  private lastTime = 0
  private lastBlock = -1
  private lastStep: object | null = null

  constructor(initial: Snapshot) { this.past.push(initial) }

  get current(): Snapshot { return this.past[this.past.length - 1] }
  get step(): object { return this.lastStep ??= {} }

  reset(snapshot: Snapshot) {
    this.past = [snapshot]
    this.future = []
    this.lastKind = null
    this.lastStep = null
  }

  record(snapshot: Snapshot, kind: ChangeKind, now = Date.now()) {
    const joins = (step !== null && step === this.lastStep) || (kind !== 'edit' && kind === this.lastKind && now - this.lastTime < 700 && snapshot.focus.block === this.lastBlock && !(kind === 'type' && endsWord(snapshot)))
    if (joins) this.past[this.past.length - 1] = snapshot
    else this.past.push(snapshot)
    this.future = []
    this.lastKind = kind
    this.lastTime = now
    this.lastBlock = snapshot.focus.block
    this.lastStep = step ?? (joins ? this.lastStep : {})
  }

  undo(): Snapshot | null {
    if (this.past.length < 2) return null
    const undone = this.past.pop()!
    this.future.push(undone)
    this.lastKind = null
    this.lastStep = null
    const caret = changeEnd(this.current.blocks, undone.blocks)
    return caret ? { ...this.current, anchor: caret, focus: caret } : this.current
  }

  redo(): Snapshot | null {
    const next = this.future.pop()
    if (!next) return null
    this.past.push(next)
    this.lastKind = null
    this.lastStep = null
    return next
  }
}

const endsWord = ({ blocks, focus }: Snapshot) => {
  const text = blocks[focus.block]?.source ?? ''
  return /\s/.test(text[focus.offset - 1] ?? '') && /\S/.test(text[focus.offset - 2] ?? '')
}

const same = (a: Block, b: Block) => a === b || (a.kind === b.kind && a.source === b.source)

export function changeEnd(blocks: readonly Block[], other: readonly Block[]): Pos | null {
  let start = 0
  while (start < blocks.length && start < other.length && same(blocks[start], other[start])) start++
  if (start === blocks.length && start === other.length) return null
  let end = blocks.length, otherEnd = other.length
  while (end > start && otherEnd > start && same(blocks[end - 1], other[otherEnd - 1])) { end--; otherEnd-- }
  if (end === start) return start > 0 ? { block: start - 1, offset: blocks[start - 1].source.length } : { block: 0, offset: 0 }
  const text = blocks[end - 1].source
  if (otherEnd === start) return { block: end - 1, offset: text.length }
  return { block: end - 1, offset: textChangeEnd(text, other[otherEnd - 1].source, end - 1 === start && otherEnd - 1 === start) }
}

export function textChangeEnd(text: string, other: string, whole = true): number {
  let prefix = 0
  if (whole) while (prefix < text.length && prefix < other.length && text[prefix] === other[prefix]) prefix++
  let suffix = 0
  const limit = Math.min(text.length, other.length) - prefix
  while (suffix < limit && text[text.length - 1 - suffix] === other[other.length - 1 - suffix]) suffix++
  return text.length - suffix
}
