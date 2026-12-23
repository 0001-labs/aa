import type { Block } from './markdown'

export type Cell = { text: string; from: number; to: number }
export function tableRows(source: string): Cell[][] {
  let base = 0
  return source.split('\n').flatMap((line, index) => {
    const offset = base
    base += line.length + 1
    if (index === 1) return []
    const boundaries = [-1]
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '\\') { i++; continue }
      if (line[i] === '|') boundaries.push(i)
    }
    boundaries.push(line.length)
    const cells: Cell[] = []
    for (let i = 1; i < boundaries.length; i++) {
      const start = boundaries[i - 1] + 1, end = boundaries[i]
      if ((i === 1 || i === boundaries.length - 1) && !line.slice(start, end).trim()) continue
      const raw = line.slice(start, end)
      const from = start + (raw.match(/^[ \t]?/)?.[0].length ?? 0)
      const to = Math.max(from, end - (raw.match(/[ \t]?$/)?.[0].length ?? 0))
      cells.push({ text: line.slice(from, to), from: offset + from, to: offset + to })
    }
    return [cells]
  })
}
export const cellAt = (source: string, offset: number) => tableRows(source).flat().find(cell => offset >= cell.from && offset <= cell.to)
export function cellIndex(rows: readonly (readonly Cell[])[], offset: number): [number, number] {
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) if (rows[r][c].to >= offset) return [r, c]
  return [rows.length - 1, Math.max(0, (rows.at(-1)?.length ?? 1) - 1)]
}

export const cellSource = (text: string) => text.replace(/\r\n?|\n/g, '<br>').replace(/(?<!\\)\|/g, '\\|')
export function cellRange(source: string, from: number, to: number): Cell[][] | null {
  const rows = tableRows(source)
  const [ra, ca] = cellIndex(rows, Math.min(from, to)), [rb, cb] = cellIndex(rows, Math.max(from, to))
  if (ra === rb) return null
  const left = Math.min(ca, cb), right = Math.max(ca, cb)
  return rows.slice(ra, rb + 1).map(row => row.slice(left, right + 1))
}
export const inOneCell = (source: string, from: number, to: number) => tableRows(source).flat().some(cell => from >= cell.from && to <= cell.to)
export type Alignment = 'start' | 'center' | 'end' | null
export function tableAlignments(source: string): Alignment[] {
  const line = source.split('\n')[1] ?? ''
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(cell => {
    const text = cell.trim(), start = text.startsWith(':'), end = text.endsWith(':')
    return start && end ? 'center' : end ? 'end' : start ? 'start' : null
  })
}
export const NARROWEST = 4

export function tableWidths(source: string): (number | null)[] {
  const line = source.split('\n')[1] ?? ''
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(cell => {
    const dashes = cell.trim().replace(/:/g, '').length
    return dashes > 3 ? dashes : null
  })
}
const delimiterOf = (alignment: Alignment | undefined, width: number | null | undefined) => {
  const dashes = '-'.repeat(Math.max(3, width ?? 3))
  return alignment === 'center' ? `:${dashes}:` : alignment === 'end' ? `${dashes}:` : alignment === 'start' ? `:${dashes}` : dashes
}
export function setTableWidths(source: string, widths: readonly (number | null)[]): string {
  const lines = source.split('\n'), alignments = tableAlignments(source)
  lines[1] = `| ${widths.map((width, index) => delimiterOf(alignments[index], width)).join(' | ')} |`
  return lines.join('\n')
}
export function writeTable(rows: readonly (readonly string[])[], alignments: readonly Alignment[] = [], widths: readonly (number | null)[] = []): string {
  const width = Math.max(1, ...rows.map(row => row.length))
  const line = (row: readonly string[]) => `| ${Array.from({ length: width }, (_, i) => cellSource(row[i] ?? '')).join(' | ')} |`
  const delimiter = `| ${Array.from({ length: width }, (_, i) => delimiterOf(alignments[i], widths[i])).join(' | ')} |`
  return [line(rows[0] ?? ['']), delimiter, ...rows.slice(1).map(line)].join('\n')
}
export function fromTSV(text: string): string | null {
  if (!text.includes('\t')) return null
  const rows = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => line.split('\t'))
  if (rows.some(row => row.length < 2 || row.length !== rows[0].length)) return null
  return writeTable(rows)
}
export type TableAction = 'add-row' | 'delete-row' | 'add-column' | 'delete-column' | 'bold-header'
export function editTable(block: Block, action: TableAction, row: number, column: number): string {
  const rows = tableRows(block.source).map(row => row.map(cell => cell.text))
  const alignments = tableAlignments(block.source), widths = tableWidths(block.source)
  const width = Math.max(1, ...rows.map(row => row.length))
  rows.forEach(row => { while (row.length < width) row.push('') })
  if (action === 'add-row') rows.splice(row + 1, 0, Array(width).fill(''))
  if (action === 'delete-row' && row > 0 && rows.length > 1) rows.splice(row, 1)
  if (action === 'bold-header') {
    const bold = /^\*\*(.+)\*\*$/
    const written = rows[0].filter(cell => cell.trim())
    const all = written.length > 0 && written.every(cell => bold.test(cell))
    rows[0] = rows[0].map(cell => !cell.trim() ? cell : all ? cell.replace(bold, '$1') : bold.test(cell) ? cell : `**${cell}**`)
  }
  if (action === 'add-column') { rows.forEach(row => row.splice(column + 1, 0, '')); alignments.splice(column + 1, 0, null); widths.splice(column + 1, 0, null) }
  if (action === 'delete-column' && width > 1) { rows.forEach(row => row.splice(column, 1)); alignments.splice(column, 1); widths.splice(column, 1) }
  return writeTable(rows, alignments, widths)
}
