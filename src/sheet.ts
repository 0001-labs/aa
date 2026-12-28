import '@0001-labs/design-system-1/ds1/4-page/ds-overlay'
import { control, iconElement } from './icons'
import { word } from './words'

export type SheetRow = { id: string; label: string; icon?: string; key?: string; run(): void }
export type SheetGroup = { label?: string; rows: readonly SheetRow[] }
export type SheetOptions = {
  title: string
  nonModal?: boolean
  groups: readonly SheetGroup[]
  root: Element
  onClose?(chosen: SheetRow | null): void
}

export function openSheet(options: SheetOptions): () => void {
  const doc = options.root.ownerDocument
  const overlay = doc.adoptNode(document.createElement('ds-overlay'))
  overlay.type = 'sheet'
  overlay.nonModal = !!options.nonModal
  const dialog = doc.createElement('dialog')
  dialog.className = 'aa-ui aa-sheet'
  dialog.setAttribute('aria-label', word(options.title))
  const head = doc.createElement('div'); head.className = 'aa-sheet-head'
  const title = doc.createElement('h2'); title.dataset.dsOverlay = 'title'; title.textContent = word(options.title)
  const cancel = control(doc); cancel.dataset.dsOverlayDismiss = ''; cancel.textContent = word('Cancel')
  head.append(title, cancel); dialog.append(head)
  let chosen: SheetRow | null = null
  for (const group of options.groups) {
    if (!group.rows.length) continue
    const section = doc.adoptNode(document.createElement('ds-menu'))
    section.className = 'aa-sheet-group'; section.compact = true; section.setAttribute('role', 'menu')
    section.setAttribute('aria-label', word(group.label ?? options.title))
    if (group.label) {
      const label = doc.createElement('div'); label.dataset.dsMenuLabel = ''; label.textContent = word(group.label)
      section.append(label)
    }
    for (const row of group.rows) {
      const button = control(doc); button.menuItem = true; button.setAttribute('role', 'menuitem'); button.dataset.command = row.id
      const words = doc.createElement('span'); words.className = 'aa-sheet-words'; words.textContent = word(row.label)
      button.append(iconElement(row.icon ?? '', doc), words)
      if (row.key) { const key = doc.createElement('span'); key.slot = 'trailing'; key.setAttribute('aria-hidden', 'true'); key.textContent = row.key; button.append(key) }
      button.addEventListener('click', () => { chosen = row; overlay.close() })
      section.append(button)
    }
    dialog.append(section)
  }
  dialog.addEventListener('close', () => {
    const leaving = dialog.getAnimations().map(animation => animation.finished)
    void Promise.allSettled(leaving).then(() => overlay.remove())
    options.onClose?.(chosen)
    chosen?.run()
  }, { once: true })
  overlay.append(dialog)
  options.root.append(overlay)
  void overlay.show({ immediate: true })
  return () => overlay.close()
}
