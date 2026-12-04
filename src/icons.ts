import box from '@0001-labs/design-system-1/ds1/x-icon/box.svg?raw'
import chevronDown from '@0001-labs/design-system-1/ds1/x-icon/chevron-down.svg?raw'
import chevronUp from '@0001-labs/design-system-1/ds1/x-icon/chevron-up.svg?raw'
import color from '@0001-labs/design-system-1/ds1/x-icon/color.svg?raw'
import column from '@0001-labs/design-system-1/ds1/x-icon/column.svg?raw'
import connect from '@0001-labs/design-system-1/ds1/x-icon/connect.svg?raw'
import cursor from '@0001-labs/design-system-1/ds1/x-icon/cursor.svg?raw'
import duplicate from '@0001-labs/design-system-1/ds1/x-icon/duplicate.svg?raw'
import right from '@0001-labs/design-system-1/ds1/x-icon/right.svg?raw'
import slash from '@0001-labs/design-system-1/ds1/x-icon/slash.svg?raw'
import tabs from '@0001-labs/design-system-1/ds1/x-icon/tabs.svg?raw'
import underline from '@0001-labs/design-system-1/ds1/x-icon/underline.svg?raw'
import undo from '@0001-labs/design-system-1/ds1/x-icon/undo.svg?raw'

const own = import.meta.glob<string>('./icons/*.svg', { query: '?raw', import: 'default', eager: true })
const shared: Record<string, string> = { box, 'chevron-down': chevronDown, 'chevron-up': chevronUp, color, column, connect, cursor, duplicate, right, slash, tabs, underline, undo }

export const icons: Record<string, string> = {
  ...shared,
  ...Object.fromEntries(Object.entries(own).map(([path, svg]) => [path.slice('./icons/'.length, -'.svg'.length), svg])),
}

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
  picture.className = 'aa-icon'
  picture.style.maskImage = iconMask(name)
  return picture
}
