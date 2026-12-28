import '@0001-labs/design-system-1/ds1/2-core/ds-button'
import '@0001-labs/design-system-1/ds1/3-unit/ds-menu'
import background from '@0001-labs/design-system-1/ds1/x-icon/background.svg?raw'
import bold from '@0001-labs/design-system-1/ds1/x-icon/bold.svg?raw'
import box from '@0001-labs/design-system-1/ds1/x-icon/box.svg?raw'
import bullet from '@0001-labs/design-system-1/ds1/x-icon/bullet.svg?raw'
import callout from '@0001-labs/design-system-1/ds1/x-icon/callout.svg?raw'
import check from '@0001-labs/design-system-1/ds1/x-icon/check.svg?raw'
import chevronDown from '@0001-labs/design-system-1/ds1/x-icon/chevron-down.svg?raw'
import chevronUp from '@0001-labs/design-system-1/ds1/x-icon/chevron-up.svg?raw'
import close from '@0001-labs/design-system-1/ds1/x-icon/close.svg?raw'
import codeBlock from '@0001-labs/design-system-1/ds1/x-icon/code-block.svg?raw'
import code from '@0001-labs/design-system-1/ds1/x-icon/code.svg?raw'
import color from '@0001-labs/design-system-1/ds1/x-icon/color.svg?raw'
import column from '@0001-labs/design-system-1/ds1/x-icon/column.svg?raw'
import comment from '@0001-labs/design-system-1/ds1/x-icon/comment.svg?raw'
import connect from '@0001-labs/design-system-1/ds1/x-icon/connect.svg?raw'
import copy from '@0001-labs/design-system-1/ds1/x-icon/copy.svg?raw'
import cursor from '@0001-labs/design-system-1/ds1/x-icon/cursor.svg?raw'
import deleteIcon from '@0001-labs/design-system-1/ds1/x-icon/delete.svg?raw'
import divider from '@0001-labs/design-system-1/ds1/x-icon/divider.svg?raw'
import down from '@0001-labs/design-system-1/ds1/x-icon/down.svg?raw'
import duplicate from '@0001-labs/design-system-1/ds1/x-icon/duplicate.svg?raw'
import equation from '@0001-labs/design-system-1/ds1/x-icon/equation.svg?raw'
import h1 from '@0001-labs/design-system-1/ds1/x-icon/h1.svg?raw'
import h2 from '@0001-labs/design-system-1/ds1/x-icon/h2.svg?raw'
import h3 from '@0001-labs/design-system-1/ds1/x-icon/h3.svg?raw'
import handle from '@0001-labs/design-system-1/ds1/x-icon/handle.svg?raw'
import image from '@0001-labs/design-system-1/ds1/x-icon/image.svg?raw'
import indent from '@0001-labs/design-system-1/ds1/x-icon/indent.svg?raw'
import italic from '@0001-labs/design-system-1/ds1/x-icon/italic.svg?raw'
import link from '@0001-labs/design-system-1/ds1/x-icon/link.svg?raw'
import mention from '@0001-labs/design-system-1/ds1/x-icon/mention.svg?raw'
import note from '@0001-labs/design-system-1/ds1/x-icon/note.svg?raw'
import numbered from '@0001-labs/design-system-1/ds1/x-icon/numbered.svg?raw'
import outdent from '@0001-labs/design-system-1/ds1/x-icon/outdent.svg?raw'
import plus from '@0001-labs/design-system-1/ds1/x-icon/plus.svg?raw'
import quote from '@0001-labs/design-system-1/ds1/x-icon/quote.svg?raw'
import right from '@0001-labs/design-system-1/ds1/x-icon/right.svg?raw'
import search from '@0001-labs/design-system-1/ds1/x-icon/search.svg?raw'
import send from '@0001-labs/design-system-1/ds1/x-icon/send.svg?raw'
import slash from '@0001-labs/design-system-1/ds1/x-icon/slash.svg?raw'
import strike from '@0001-labs/design-system-1/ds1/x-icon/strike.svg?raw'
import table from '@0001-labs/design-system-1/ds1/x-icon/table.svg?raw'
import tabs from '@0001-labs/design-system-1/ds1/x-icon/tabs.svg?raw'
import text from '@0001-labs/design-system-1/ds1/x-icon/text.svg?raw'
import todo from '@0001-labs/design-system-1/ds1/x-icon/todo.svg?raw'
import toggle from '@0001-labs/design-system-1/ds1/x-icon/toggle.svg?raw'
import underline from '@0001-labs/design-system-1/ds1/x-icon/underline.svg?raw'
import undo from '@0001-labs/design-system-1/ds1/x-icon/undo.svg?raw'
import up from '@0001-labs/design-system-1/ds1/x-icon/up.svg?raw'

export const icons: Record<string, string> = { background, bold, box, bullet, callout, check, 'chevron-down': chevronDown, 'chevron-up': chevronUp, close, 'code-block': codeBlock, code, color, column, comment, connect, copy, cursor, delete: deleteIcon, divider, down, duplicate, equation, h1, h2, h3, handle, image, indent, italic, link, mention, note, numbered, outdent, plus, quote, right, search, send, slash, strike, table, tabs, text, todo, toggle, underline, undo, up }

export function iconMask(name: string): string {
  let mask = masks.get(name)
  if (mask === undefined) {
    const svg = icons[name]
    masks.set(name, mask = svg ? `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/currentColor/g, 'black'))}")` : '')
  }
  return mask
}
const masks = new Map<string, string>()

export function iconElement(name: string, document: Document = globalThis.document): HTMLElement {
  const picture = document.createElement('span')
  picture.className = 'aa-icon ds-icon'
  picture.style.setProperty('--ds-icon', iconMask(name))
  return picture
}

export function control(doc: Document) {
  const node = doc.adoptNode(document.createElement('ds-button'))
  node.setAttribute('control', 'host')
  return node
}

export function reactionMenu(doc: Document, label: string) {
  const menu = doc.adoptNode(document.createElement('ds-menu'))
  menu.className = 'aa-ui aa-controls aa-menu aa-reaction-picker'
  menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', label)
  menu.compact = true; menu.columns = 8
  return menu
}

export function menuCell(document: Document, label: string, text: string, run: () => void) {
  const cell = control(document)
  cell.menuItem = true; cell.setAttribute('role', 'menuitem'); cell.textContent = text; cell.setAttribute('aria-label', label)
  cell.addEventListener('pointerdown', event => event.preventDefault())
  cell.addEventListener('click', event => { event.preventDefault(); run() })
  return cell
}
