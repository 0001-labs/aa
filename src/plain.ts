import { breatheDot, canDictate, dictate } from './dictation'
import { paintSelection } from './selection'
import { drawStyles } from './styles'
import { word } from './words'

export type PlainEditorOptions = {
  value?: string
  readOnly?: boolean
  onChange?: (value: string) => void
  placeholder?: string
  speak?: boolean
}

export function createPlainEditor(host: HTMLElement, options: PlainEditorOptions = {}) {
  const listening = new AbortController(), { signal } = listening
  const doc = host.ownerDocument
  drawStyles(host)
  const block = doc.createElement('div')
  block.className = 'aa-block'
  block.contentEditable = options.readOnly ? 'false' : 'plaintext-only'
  block.spellcheck = false
  block.textContent = options.value ?? host.textContent ?? ''
  host.classList.add('aa', 'aa-plain')
  host.setAttribute('role', 'textbox')
  host.setAttribute('aria-multiline', 'true')
  host.replaceChildren(block)
  const speaks = !!options.speak && canDictate()
  const lower = options.placeholder ? `${options.placeholder.charAt(0).toLowerCase()}${options.placeholder.slice(1)}` : word('write')
  const offered = speaks ? word('Press space to speak, or {action}', { action: lower }) : options.placeholder ?? ''
  if (options.placeholder) host.setAttribute('aria-label', options.placeholder)
  const value = () => block.innerText
  const empty = () => host.toggleAttribute('data-empty', !value().trim())
  const say = (placeholder: string) => { if (placeholder) block.dataset.placeholder = placeholder; else delete block.dataset.placeholder }
  say(offered); empty()

  let speaking: { stop(): void; abort(): void } | null = null
  const listen = () => {
    const before = value().trim()
    const dot = Object.assign(doc.createElement('span'), { className: 'aa-prompt-caret', contentEditable: 'false' })
    dot.setAttribute('aria-hidden', 'true')
    let breath: ReturnType<typeof breatheDot> | null = null
    speaking = dictate({
      lang: doc.documentElement.lang || navigator.language,
      heard: heard => {
        const words = `${before}${before && heard ? ' ' : ''}${heard}`
        dot.toggleAttribute('data-after', !!words)
        block.replaceChildren(words, dot); empty()
        options.onChange?.(words)
      },
      audio: () => { void breath?.followVoice?.() },
      end: failure => {
        speaking = null; breath?.stop(); dot.remove()
        delete host.dataset.listening; say(failure ?? offered); empty()
        const selection = doc.getSelection()
        if (doc.activeElement === block && selection) { selection.selectAllChildren(block); selection.collapseToEnd() }
      },
    })
    if (!speaking) return
    host.dataset.listening = ''; say(word('Listening…'))
    block.append(dot)
    breath = breatheDot(dot, doc.defaultView!)
  }
  const keydown = (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return
    if (speaking) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); speaking.abort(); return }
      speaking.stop()
      return
    }
    const mac = /Mac|iPhone|iPad/.test(doc.defaultView?.navigator.platform ?? navigator.platform)
    if ((mac ? event.metaKey : event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault(); event.stopPropagation()
      const range = doc.createRange(); range.selectNodeContents(block)
      const selection = doc.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
      return
    }
    if (event.key === ' ' && speaks && !value().trim() && !event.metaKey && !event.ctrlKey && !event.altKey && block.isContentEditable) { event.preventDefault(); listen() }
  }
  const input = () => { empty(); options.onChange?.(value()) }
  const blur = () => speaking?.stop()
  const focus = () => block.focus({ preventScroll: true })
  const click = (event: MouseEvent) => { if (event.target === host) focus() }
  block.addEventListener('input', input, { signal })
  block.addEventListener('keydown', keydown, { signal })
  block.addEventListener('blur', blur, { signal })
  host.addEventListener('click', click, { signal })
  const stopSelection = paintSelection(host)
  return {
    element: host,
    get value() { return value() },
    set value(words: string) { if (value() !== words) { block.textContent = words; empty() } },
    get readOnly() { return block.contentEditable === 'false' },
    set readOnly(readOnly: boolean) {
      const editable = readOnly ? 'false' : 'plaintext-only'
      if (block.contentEditable !== editable) block.contentEditable = editable
    },
    get listening() { return !!speaking },
    focus,
    destroy() {
      listening.abort()
      speaking?.abort()
      stopSelection()
    },
  }
}
