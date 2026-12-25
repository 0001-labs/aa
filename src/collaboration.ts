import * as Y from 'yjs'
import type { Editor } from './editor'
import { textChange } from './comments'

export type PeerSelection = { id: string; label: string; anchor: Uint8Array; focus: Uint8Array }
export type CollaborationTransport = {
  initialize(markdown: string): Promise<Uint8Array>
  subscribe(receive: (state: Uint8Array) => void): () => void
  send(update: Uint8Array): Promise<void>
  loadPending?(): readonly Uint8Array[]
  savePending?(updates: readonly Uint8Array[]): void
  publishSelection?(selection: PeerSelection | null): Promise<void>
  subscribeSelections?(receive: (peers: readonly PeerSelection[]) => void): () => void
}
export type CollaborationOptions = { id: string; label?: string; onError?(error: unknown): void }
export type Collaboration = { ready: Promise<void>; flush(): Promise<void>; retry(): Promise<void>; destroy(): void; readonly pending: number }
const LOCAL = Symbol('local'), REMOTE = Symbol('remote')
const BEFORE = -1, AFTER = 0

export { textChange }

export function connectCollaboration(editor: Editor, transport: CollaborationTransport, options: CollaborationOptions): Collaboration {
  const doc = new Y.Doc(), text = doc.getText('markdown')
  const undo = new Y.UndoManager(text, { trackedOrigins: new Set([LOCAL]), captureTimeout: 700 })
  let stopped = false, applying = false, initialized = false, composing = false, sending: Promise<void> | null = null
  const updates: Uint8Array[] = [], waiting: Uint8Array[] = []
  const originalReadOnly = editor.readOnly
  editor.readOnly = true
  const fail = (error: unknown) => options.onError?.(error)
  const persist = () => { try { transport.savePending?.(updates) } catch (error) { fail(error) } }
  const heldSelection = () => {
    const selection = editor.selection()
    if (!selection) return null
    const hold = (index: number, side: number) => Y.createRelativePositionFromTypeIndex(text, Math.min(index, text.length), side)
    return { anchor: hold(selection.start, selection.start === selection.end ? BEFORE : AFTER), focus: hold(selection.end, BEFORE) }
  }
  let peers: readonly PeerSelection[] = [], peersShown = false
  const showPeers = () => {
    if (stopped || !initialized) return
    const ranges = peers.filter(peer => peer.id !== options.id).flatMap(peer => {
      try {
        const anchor = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(peer.anchor), doc)
        const focus = Y.createAbsolutePositionFromRelativePosition(Y.decodeRelativePosition(peer.focus), doc)
        if (!anchor || !focus) return []
        return [{ from: Math.min(anchor.index, focus.index), to: Math.max(anchor.index, focus.index), className: 'aa-peer-selection', label: peer.label }]
      } catch { return [] }
    })
    if (!ranges.length && !peersShown) return
    peersShown = ranges.length > 0
    editor.decorate(ranges, 'presence')
  }
  const showText = (change?: () => void) => {
    const held = heldSelection()
    change?.()
    const markdown = text.toString()
    if (editor.value === markdown) { showPeers(); return }
    applying = true
    try {
      editor.value = markdown
      if (held) {
        const a = Y.createAbsolutePositionFromRelativePosition(held.anchor, doc), b = Y.createAbsolutePositionFromRelativePosition(held.focus, doc)
        if (a && b) editor.selectRange(Math.min(a.index, b.index), b.index)
      }
    } finally { applying = false }
    showPeers()
  }
  const step = (stack: 'undoStack' | 'redoStack') => {
    if (!undo[stack].length) return false
    let caret: number | null = null
    const place = ({ delta }: Y.YTextEvent) => {
      let at = 0
      for (const { retain, insert } of delta) {
        at += retain ?? (typeof insert === 'string' ? insert.length : 0)
        if (retain === undefined) caret = at
      }
    }
    text.observe(place)
    try {
      if (stack === 'undoStack') undo.undo()
      else undo.redo()
    } finally { text.unobserve(place) }
    if (stopped || caret === null) return true
    applying = true
    try { editor.value = text.toString(); editor.selectRange(caret) } finally { applying = false }
    showPeers()
    return true
  }
  const flush = async () => {
    if (sending) return sending
    sending = (async () => {
      while (updates.length) {
        const count = updates.length
        await transport.send(count === 1 ? updates[0] : Y.mergeUpdates(updates))
        updates.splice(0, count); persist()
      }
    })()
    try { await sending } finally { sending = null }
  }
  const onUpdate = (update: Uint8Array, origin: unknown) => {
    if (stopped) return
    if (origin !== REMOTE) { updates.push(update); persist(); void flush().catch(fail) }
  }
  doc.on('update', onUpdate)
  const receive = (state: Uint8Array) => {
    if (stopped) return
    if (!initialized || composing) { waiting.push(state); return }
    try { showText(() => Y.applyUpdate(doc, state, REMOTE)) } catch (error) { fail(error) }
  }
  const composeStart = () => { composing = true }
  const composeEnd = () => {
    composing = false
    if (initialized) for (const state of waiting.splice(0)) receive(state)
  }
  const stop = transport.subscribe(receive)
  const local = (event: Event) => {
    if (applying || !initialized || stopped) return
    const change = textChange(text.toString(), editor.value, editor.selection()?.end)
    const correction = (event as CustomEvent<{ correction?: boolean } | null>).detail?.correction
    if (correction) undo.stopCapturing()
    doc.transact(() => { if (change.end > change.start) text.delete(change.start, change.end - change.start); if (change.text) text.insert(change.start, change.text) }, LOCAL)
    if (correction) undo.stopCapturing()
    showPeers()
  }
  const publish = () => {
    if (!initialized || stopped || applying || !transport.publishSelection) return
    const held = heldSelection()
    const peer = held ? { id: options.id, label: options.label ?? options.id, anchor: Y.encodeRelativePosition(held.anchor), focus: Y.encodeRelativePosition(held.focus) } : null
    void transport.publishSelection(peer).catch(fail)
  }
  const stopSelections = transport.subscribeSelections?.(next => { peers = next; showPeers() }) ?? (() => {})
  editor.element.addEventListener('aa-change', local)
  editor.element.addEventListener('aa-selectionchange', publish)
  editor.element.addEventListener('compositionstart', composeStart)
  editor.element.addEventListener('compositionend', composeEnd)
  const ready = transport.initialize(editor.value).then(state => {
    if (stopped) return
    Y.applyUpdate(doc, state, REMOTE)
    for (const state of waiting) Y.applyUpdate(doc, state, REMOTE)
    waiting.length = 0
    for (const update of transport.loadPending?.() ?? []) { Y.applyUpdate(doc, update, REMOTE); updates.push(update) }
    initialized = true
    if (updates.length) void flush().catch(fail)
    if (!stopped) showText()
    editor.readOnly = originalReadOnly
    editor.setHistoryProvider({ undo: () => step('undoStack'), redo: () => step('redoStack') })
  }).catch(error => { editor.readOnly = originalReadOnly; fail(error); throw error })
  return {
    ready, flush, retry: flush, get pending() { return updates.length },
    destroy() {
      stopped = true; stop(); stopSelections()
      editor.element.removeEventListener('aa-change', local); editor.element.removeEventListener('aa-selectionchange', publish)
      editor.element.removeEventListener('compositionstart', composeStart); editor.element.removeEventListener('compositionend', composeEnd)
      editor.setHistoryProvider(null); editor.decorate([], 'presence'); editor.readOnly = originalReadOnly
      void transport.publishSelection?.(null).catch(fail)
      undo.destroy(); doc.destroy()
    },
  }
}
