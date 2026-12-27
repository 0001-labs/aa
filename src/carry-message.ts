import { createGrid } from '@0001-labs/drag/grid'

export function carryMessage(element: HTMLElement, surface: HTMLElement, unit: () => number, { may, lift, drop }: { may(): boolean; lift(): void; drop(moved: boolean): void }): () => void {
  const grid = createGrid()
  const shift = (x: number, y: number) => { element.style.translate = x || y ? `${x}px ${y}px` : '' }
  const letGo = (x: number, y: number) => { shift(x * unit(), y * unit()); drop(!!(x || y)); shift(0, 0) }
  const stops = [
    grid.surface({ element: surface, unit }),
    grid.source({ element, surface, press: () => may() ? {
      onStart: lift,
      onMove: ({ point, origin }) => shift((point.x - origin.x) * unit(), (point.y - origin.y) * unit()),
      onDrop: ({ moved }) => letGo(moved.x, moved.y),
      onCancel: () => { if (element.hasAttribute('data-carried')) letGo(0, 0) },
    } : null }),
  ]
  return () => { stops.forEach(stop => stop()); grid.destroy() }
}
