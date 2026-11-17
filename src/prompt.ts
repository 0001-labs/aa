import { breatheDot, listeningFailure, recognition, type SpeechRecognitionLike } from './dictation'
import { glisten, lightness } from './shimmer'
import { word } from './words'

export type Prompter = (prompt: string, context: PromptContext) => Promise<string | PromptAnswer>

export type PromptAnswer = { document?: string; edits?: { find: string; replace: string }[]; insert?: string }


export type PromptContext = {
  kind: 'writing' | 'diagram'
  text: string
  before?: string
  after?: string
  document?: string
  signal: AbortSignal
}

export type PromptOptions = {
  place: () => DOMRect
  indent?: number
  type: Element
  placeholder?: string
  listen?: boolean
  about: () => Element[]
  send: (prompt: string, signal: AbortSignal) => Promise<void>
  grow?: (height: number) => void
  close: (sent: boolean) => void
  root?: Element
}

export type OpenPrompt = { readonly element: HTMLElement; close(): void }

export function openPrompt(options: PromptOptions): OpenPrompt {
  const doc = options.type.ownerDocument
  const view = doc.defaultView!
  const field = doc.createElement('div')
  field.className = 'aa-prompt'
  field.setAttribute('role', 'textbox')
  field.setAttribute('aria-label', word('Ask AI'))
  field.dataset.placeholder = options.placeholder ?? word('Ask AI or press space to speak')
  field.spellcheck = false
  try { field.contentEditable = 'plaintext-only' } catch { field.contentEditable = 'true' }
  if (field.contentEditable !== 'plaintext-only') field.contentEditable = 'true'
  const style = view.getComputedStyle(options.type)
  for (const property of ['font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height']) field.style.setProperty(property, style.getPropertyValue(property))
  const light = lightness(style.color)
  if (light !== null && light > 0.5) field.dataset.dark = ''
  const root = options.root ?? doc.body
  root.append(field)
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => options.grow?.(field.offsetHeight))
  resize?.observe(field)
  const inPage = root === doc.body
  if (inPage) field.dataset.placed = 'page'
  const origin = () => {
    if (!inPage) return { x: 0, y: 0 }
    if (view.getComputedStyle(root).position !== 'static') { const box = root.getBoundingClientRect(); return { x: -box.left - root.clientLeft, y: -box.top - root.clientTop } }
    return { x: view.scrollX, y: view.scrollY }
  }
  const place = () => {
    const rect = options.place(), at = origin()
    Object.assign(field.style, { left: `${rect.left + at.x}px`, top: `${rect.top + at.y}px`, width: `${Math.max(rect.width, 80)}px`, minHeight: `${rect.height}px`, textIndent: options.indent ? `${options.indent}px` : '' })
  }
  place()
  field.focus({ preventScroll: true })

  let closed = false
  let sending: AbortController | null = null
  let stopGlisten = () => {}
  let listening: SpeechRecognitionLike | null = null
  let heard: HTMLElement | null = null
  let dot: HTMLElement | null = null
  let level: { frame: number; stop: () => void } | null = null
  const caretAtDot = () => {
    if (!dot) return
    const range = doc.createRange(); range.setStartBefore(dot); range.collapse(true)
    const selection = view.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
  }
  const worded = () => { if (dot) dot.toggleAttribute('data-after', !!text()) }
  const stopDot = () => {
    dot?.remove(); dot = null
    if (level) { level.stop(); level = null }
  }
  const breathe = () => {
    if (!dot) return null
    const breath = breatheDot(dot, view)
    level = { frame: 0, stop: breath.stop }
    return breath.followVoice
  }

  const text = () => (field.textContent ?? '').replace(/\s+/g, ' ').trim()
  const close = (sent = false) => {
    if (closed) return
    closed = true
    sending?.abort()
    listening?.abort()
    stopDot()
    stopGlisten()
    resize?.disconnect()
    field.remove()
    options.grow?.(0)
    view.removeEventListener('scroll', place, true)
    view.removeEventListener('resize', place)
    options.close(sent)
  }

  const listen = () => {
    const speech = recognition()
    if (!speech) { field.dataset.placeholder = word('Speaking is not available in this browser'); return }
    listening = speech
    field.dataset.listening = ''
    dot = Object.assign(doc.createElement('span'), { className: 'aa-prompt-caret', contentEditable: 'false' })
    dot.setAttribute('aria-hidden', 'true')
    field.append(dot)
    worded()
    caretAtDot()
    field.dataset.placeholder = word('Listening…')
    speech.lang = doc.documentElement.lang || navigator.language
    speech.continuous = true
    speech.interimResults = true
    let failure: string | null = null
    speech.onresult = event => {
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index]
        const words = result[0]?.transcript ?? ''
        heard ??= Object.assign(doc.createElement('i'), { className: 'aa-prompt-heard', contentEditable: 'false' })
        if (!heard.isConnected) dot ? dot.before(heard) : field.append(heard)
        heard.textContent = `${heard.previousSibling && !/\s$/.test(heard.previousSibling.textContent ?? '') ? ' ' : ''}${words.trim()}`
        if (result.isFinal) {
          heard.removeAttribute('class')
          heard.removeAttribute('contenteditable')
          heard.textContent = `${text() && !/\s$/.test(field.textContent ?? '') && heard.previousSibling ? ' ' : ''}${words.trim()}`
          heard = null
        }
      }
      worded()
      const selection = view.getSelection()
      const away = !!selection?.rangeCount && field.contains(selection.anchorNode) && !(selection.isCollapsed && dot && selection.anchorNode === field && field.childNodes[selection.anchorOffset] === dot)
      if (!away) caretAtDot()
    }
    speech.onend = () => { listening = null; stopDot(); delete field.dataset.listening; field.dataset.placeholder = failure ?? options.placeholder ?? word('Ask AI to write') }
    speech.onerror = event => { failure = listeningFailure(event.error) ?? failure; speech.onend?.() }
    try { speech.start() } catch { failure = word('Speaking could not start here'); speech.onend?.(); return }
    const followVoice = breathe()
    if (followVoice) speech.onaudiostart = () => { void followVoice() }
  }

  const send = async () => {
    const prompt = text()
    if (!prompt || sending) return
    listening?.stop()
    sending = new AbortController()
    field.contentEditable = 'false'
    field.dataset.loading = ''
    field.setAttribute('aria-busy', 'true')
    stopGlisten = glisten([field, ...options.about()])
    try {
      await options.send(prompt, sending.signal)
      close(true)
    } catch {
      if (closed) return
      stopGlisten()
      sending = null
      delete field.dataset.loading
      field.removeAttribute('aria-busy')
      field.dataset.failed = ''
      field.contentEditable = 'plaintext-only'
      if (field.contentEditable !== 'plaintext-only') field.contentEditable = 'true'
      field.focus({ preventScroll: true })
    }
  }

  field.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.isComposing) return
    delete field.dataset.failed
    if (event.key === 'Escape') { event.preventDefault(); close(); return }
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); return }
    if (event.key === 'Backspace' && !field.textContent) { event.preventDefault(); close(); return }
    if (event.key === ' ' && !field.textContent && !listening) { event.preventDefault(); listen() }
  })
  field.addEventListener('beforeinput', event => {
    event.stopPropagation()
    if (event.isComposing || listening || field.textContent) return
    if (event.inputType === 'insertText' && (event.data === ' ' || event.data === '\u00a0')) { event.preventDefault(); listen() }
  })
  for (const type of ['keyup', 'keypress', 'input', 'paste', 'cut', 'copy', 'pointerdown', 'click'] as const) field.addEventListener(type, event => event.stopPropagation())
  field.addEventListener('blur', () => { if (!sending && !listening && !text()) close() })
  view.addEventListener('scroll', place, true)
  view.addEventListener('resize', place)
  if (options.listen) listen()
  return { element: field, close: () => close() }
}

