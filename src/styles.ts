import css from './aa.css?inline'

export function drawStyles(host: HTMLElement) {
  const root = host.getRootNode()
  const doc = host.ownerDocument
  const target = (root as ShadowRoot).host ? root as ShadowRoot : doc.head ?? doc.documentElement
  if (target.querySelector('style[data-aa-styles]')) return
  if (target !== root && doc.defaultView?.getComputedStyle(doc.documentElement).getPropertyValue('--aa-sheet').trim()) return
  const style = doc.createElement('style')
  style.dataset.aaStyles = ''
  style.textContent = css
  target.prepend(style)
}
