export type DiagramEdge = 'top' | 'right' | 'bottom' | 'left'
export const DIAGRAM_COLORS = ['light-green', 'light-blue', 'pink', 'yellow', 'orange', 'red', 'white'] as const
export type DiagramColor = typeof DIAGRAM_COLORS[number]
export type DiagramBox = { text: string; x: number; y: number; w: number; color?: DiagramColor; shared?: Partial<Record<DiagramEdge, true>> }
export type DiagramLabel = { text: string; x: number; y: number; w: number; title?: true }
export type DiagramPostIt = { text: string; x: number; y: number; w: number; h: number; color?: DiagramColor }
export type DiagramGroup = {
  kind: 'box' | 'stack' | 'post-it' | 'month' | 'grid' | 'chart'
  line: number
  end: number
  name?: string
  boxes: { text: string; line: number; color?: DiagramColor }[]
  x: number; y: number; w: number; h: number
  placed: boolean
  color?: DiagramColor
}
export type DiagramDay = {
  text: string; x: number; y: number; color?: DiagramColor; name?: true; shared?: Partial<Record<DiagramEdge, true>>
  head?: true
  row?: true
  edge?: true
  slant?: true
  marker?: true
}
export type DiagramChart = {
  x: number; y: number; w: number; h: number
  frame: { x: number; y: number; w: number; h: number }
  across: { text: string; at: number }[]
  down: { text: string; at: number }[]
  series: { color: DiagramColor; points: { x: number; y: number }[]; end: string; endAt: number }[]
}
export type DiagramSegment = { x1: number; y1: number; x2: number; y2: number }
export type DiagramLine = { segments: DiagramSegment[]; arrow: boolean }
export type DiagramJoin = { line: number; from: string; to: string }

export type Diagram = {
  columns: number
  rows: number
  labels: DiagramLabel[]
  postIts: DiagramPostIt[]
  boxes: DiagramBox[]
  days: DiagramDay[]
  charts: DiagramChart[]
  lines: DiagramLine[]
  groups: DiagramGroup[]
  joins: DiagramJoin[]
  unread: number[]
}

type Group = {
  label?: string
  boxes: string[]
  boxLines: number[]
  end: number
  tints?: (DiagramColor | undefined)[]
  x?: number
  y?: number
  w: number
  h?: number
  postIt?: true
  month?: { year: number; month: number; marks: Map<number, DiagramColor>; names?: string[]; marker?: true }
  grid?: { columns: number; rows: number; marks: Map<string, DiagramColor>; across?: string[]; down?: string[]; marker?: true }
  chart?: { columns: number; rows: number; across?: string[]; down?: number[]; series: { color: DiagramColor; values: number[] }[] }
  color?: DiagramColor
  line: number
}
type Rect = { x: number; y: number; w: number; h: number }

export const DIAGRAM_BOX_WIDTH = 4
export const DIAGRAM_MAX_WIDTH = 40
export const DIAGRAM_STEP = 2
export const DIAGRAM_FLOW_COLUMNS = 12
export const DIAGRAM_POST_IT_SIZE = 12
export const DIAGRAM_MONTH_WIDTH = 7
const GUTTER = 2
const MAX_SQUARES = 200

export function diagramBoxWidth(written?: number): number {
  if (written === undefined || !Number.isFinite(written)) return DIAGRAM_BOX_WIDTH
  return Math.max(DIAGRAM_BOX_WIDTH, Math.min(DIAGRAM_MAX_WIDTH, Math.floor(written / DIAGRAM_BOX_WIDTH) * DIAGRAM_BOX_WIDTH))
}

const onColumn = (x: number) => Math.round(x / DIAGRAM_BOX_WIDTH) * DIAGRAM_BOX_WIDTH
const onStep = (x: number) => Math.round(x / DIAGRAM_STEP) * DIAGRAM_STEP
const nextStep = (x: number) => Math.ceil(x / DIAGRAM_STEP) * DIAGRAM_STEP

export type DiagramLayoutOptions = { room?: number }

export type DiagramMeasure = (text: string) => number | undefined

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})[ \t]*diagram(?:[ \t]+[^`\n]*?)?[ \t]*$/i
const TITLE = /^#{1,4}[ \t]+(.+)$/
const COMMENT = /^\/\//
const JOIN = /[ \t]+(<->|->|<-|--)[ \t]+/
const PLACE = /[ \t]+@[ \t]*(\d{1,3})(?:[ \t]*,[ \t]*|[ \t]+)(\d{1,3})(?=[ \t]|$)/
const WIDTH = /[ \t]+w(\d{1,2})(?=[ \t]|$)/i
const COLOR = new RegExp(`[ \\t]+(${DIAGRAM_COLORS.join('|')})(?=[ \\t]|$)`, 'i')
const BOX_COLOR = new RegExp(`^(.*\\S)[ \\t]+(${DIAGRAM_COLORS.join('|')})$`, 'i')
const HEIGHT = /[ \t]+h(\d{1,2})(?=[ \t]|$)/i
const SINGLE = /^\[(.+)\]$/
const POST_IT = /^\{(.+)\}$/
const BULLET = /^[-*+][ \t]+(.*)$/
const MONTH = /(?:^|[ \t]+)\(([1-9]\d{3})-(0?[1-9]|1[0-2])(?:[ \t]+(marker))?\)(?=[ \t]|$)/i
const GRID = /(?:^|[ \t]+)\(([1-9]\d?)[x×]([1-9]\d?)(?:[ \t]+(marker))?\)(?=[ \t]|$)/i
const CHART = /(?:^|[ \t]+)\(chart[ \t]+([1-9]\d?)[x×]([1-9]\d?)\)(?=[ \t]|$)/i
const SERIES = new RegExp(`^(${DIAGRAM_COLORS.join('|')})((?:[ \\t,]+-?\\d+(?:\\.\\d+)?)+)$`, 'i')
const NUMBERS = /^-?\d+(?:\.\d+)?(?:[ \t,]+-?\d+(?:\.\d+)?)*$/
const CHART_BEFORE = 1
const CHART_AFTER = 2
const CHART_PAD = 1
const SQUARES = new RegExp(`^(${DIAGRAM_COLORS.join('|')})((?:[ \\t,]+\\d{1,2}(?:-\\d{1,2})?(?::\\d{1,2}(?:-\\d{1,2})?)?)+)$`, 'i')
export const DIAGRAM_GRID_SIDE = 60
export function gridHeadRows(names: string[]): number {
  const longest = Math.max(0, ...names.map(name => [...name].length))
  return longest <= 3 ? 1 : Math.ceil(longest * 0.32 + 0.75)
}

const MARKS = new RegExp(`^(${DIAGRAM_COLORS.join('|')})((?:[ \\t,]+\\d{1,2}(?:-\\d{1,2})?)+)$`, 'i')

function monthShape(year: number, month: number): { first: number; count: number } {
  return {
    first: (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7,
    count: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  }
}

export function isDiagramBlock(text: string): boolean {
  const lines = text.replace(/\r\n?/g, '\n').trim().split('\n')
  if (lines.length < 2) return false
  const open = FENCE_OPEN.exec(lines[0])
  if (!open) return false
  const close = lines[lines.length - 1].trim()
  return close[0] === open[1][0] && /^(`{3,}|~{3,})$/.test(close) && close.length >= open[1].length
}

export function diagramWraps(fence: string): boolean {
  return /^ {0,3}(?:`{3,}|~{3,})[ \t]*diagram\b[^\n]*[ \t]wrap\b/i.test(fence.split('\n')[0] ?? '')
}

export function diagramFenceWrapped(fence: string, wrap: boolean): string {
  const without = fence.replace(/[ \t]+wrap\b/i, '')
  return wrap ? `${without.trimEnd()} wrap` : without
}

export function diagramSource(block: string): string {
  const lines = block.replace(/\r\n?/g, '\n').trim().split('\n')
  return lines.slice(1, -1).join('\n')
}

export function diagramFences(text: string): { start: number; end: number }[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const fences: { start: number; end: number }[] = []
  let other: string | null = null
  for (let index = 0; index < lines.length; index++) {
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(lines[index])
    if (other) {
      if (fence && fence[1][0] === other[0] && fence[1].length >= other.length && !lines[index].trim().slice(fence[1].length).trim()) other = null
      continue
    }
    const open = FENCE_OPEN.exec(lines[index])
    if (open) {
      const mark = open[1]
      const end = lines.findIndex((line, at) => at > index && new RegExp(`^ {0,3}${mark[0] === '`' ? '`' : '~'}{${mark.length},}[ \t]*$`).test(line))
      if (end < 0) break
      fences.push({ start: index, end })
      index = end
      continue
    }
    if (fence) other = fence[1]
  }
  return fences
}

export function writingLineRows(text: string): number {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let rows = lines.length
  for (const { start, end } of diagramFences(text)) {
    rows += Math.max(1, layoutDiagram(lines.slice(start + 1, end).join('\n')).rows) - (end - start + 1)
  }
  return Math.max(1, rows)
}

export function diagramListColumns(text: string): number {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let squares = 0
  for (const { start, end } of diagramFences(text)) {
    squares = Math.max(squares, layoutDiagram(lines.slice(start + 1, end).join('\n')).columns)
  }
  return Math.ceil(squares / DIAGRAM_BOX_WIDTH)
}

export function diagramBlockRows(block: string): number {
  return Math.max(1, layoutDiagram(diagramSource(block)).rows)
}

function monthWeeks(year: number, month: number): number {
  const { first, count } = monthShape(year, month)
  return Math.ceil((first + count) / DIAGRAM_MONTH_WIDTH)
}

const clamp = (value: number, max = MAX_SQUARES) => Math.max(0, Math.min(max, value))
const key = (name: string) => name.trim().toLowerCase()

export function layoutDiagram(source: string, measure?: DiagramMeasure, options: DiagramLayoutOptions = {}): Diagram {
  const labels: DiagramLabel[] = []
  const groups: Group[] = []
  const joins: { from: string; to: string; arrow: boolean; reverse: boolean; line: number }[] = []
  const unread: number[] = []
  let title: string | undefined
  let current: Group | undefined

  source.replace(/\r\n?/g, '\n').split('\n').forEach((raw, index) => {
    const number = index + 1
    const text = raw.replace(/\t/g, '  ')
    const line = text.trim()
    if (!line || COMMENT.test(line)) return
    const heading = TITLE.exec(line)
    if (heading && title === undefined && !groups.length) { title = heading[1].trim(); return }
    const indented = /^\s/.test(text)
    const bullet = BULLET.exec(line)
    if ((indented || bullet) && current) {
      current.end = number
      if (current.postIt) { unread.push(number); return }
      if (current.month) {
        const said = (bullet ? bullet[1] : line).trim()
        const marks = MARKS.exec(said)
        const names = said.split(/[ \t]+/)
        if (marks) {
          const color = marks[1].toLowerCase() as DiagramColor
          for (const span of marks[2].split(/[ \t,]+/).filter(Boolean)) {
            const [from, to = from] = span.split('-').map(Number)
            for (let day = from; day <= to; day++) current.month.marks.set(day, color)
          }
        } else if (names.length === DIAGRAM_MONTH_WIDTH && !current.month.names) current.month.names = names
        else unread.push(number)
        return
      }
      if (current.chart) {
        const chart = current.chart
        const said = (bullet ? bullet[1] : line).trim()
        const series = SERIES.exec(said)
        if (series) chart.series.push({ color: series[1].toLowerCase() as DiagramColor, values: series[2].split(/[ \t,]+/).filter(Boolean).map(Number) })
        else if (!chart.across) chart.across = said.split(/[ \t]+/)
        else if (NUMBERS.test(said) && !chart.down) chart.down = said.split(/[ \t,]+/).map(Number)
        else unread.push(number)
        return
      }
      if (current.grid) {
        const grid = current.grid
        const said = (bullet ? bullet[1] : line).trim()
        const squares = SQUARES.exec(said)
        const names = said.split(/[ \t]+/)
        if (squares) {
          const color = squares[1].toLowerCase() as DiagramColor
          for (const span of squares[2].split(/[ \t,]+/).filter(Boolean)) {
            const [across, down = `1-${grid.rows}`] = span.split(':')
            const [left, right = left] = across.split('-').map(Number)
            const [upper, lower = upper] = down.split('-').map(Number)
            for (let column = Math.max(1, left); column <= Math.min(grid.columns, right); column++) {
              for (let row = Math.max(1, upper); row <= Math.min(grid.rows, lower); row++) grid.marks.set(`${column}:${row}`, color)
            }
          }
        } else if (names.length === grid.columns && !grid.across) grid.across = names
        else if ((names.length === grid.rows || names.length === grid.rows + 1) && !grid.down) grid.down = names
        else unread.push(number)
        return
      }
      const box = (bullet ? bullet[1] : line).trim()
      if (!box) return
      const tinted = BOX_COLOR.exec(box)
      current.boxes.push((tinted ? tinted[1] : box).replace(SINGLE, '$1'))
      current.boxLines.push(number)
      if (tinted) (current.tints ??= [])[current.boxes.length - 1] = tinted[2].toLowerCase() as DiagramColor
      return
    }
    if (JOIN.test(line)) {
      const parts = line.split(JOIN)
      for (let at = 0; at + 2 < parts.length; at += 2) {
        const op = parts[at + 1]
        const from = parts[at].trim(), to = parts[at + 2].trim()
        if (!from || !to) continue
        joins.push({ from, to, arrow: op !== '--', reverse: op === '<-', line: number })
        if (op === '<->') joins.push({ from: to, to: from, arrow: true, reverse: false, line: number })
      }
      current = undefined
      return
    }
    let name = line
    let x: number | undefined, y: number | undefined
    let w: number | undefined
    let h: number | undefined
    const place = PLACE.exec(` ${name}`)
    if (place) {
      x = clamp(Number(place[1])); y = clamp(Number(place[2]))
      name = ` ${name}`.replace(PLACE, '').trim()
    }
    const height = /^\{/.test(name) ? HEIGHT.exec(` ${name}`) : null
    if (height) {
      h = Math.max(1, Math.min(MAX_SQUARES, Number(height[1])))
      name = ` ${name}`.replace(HEIGHT, '').trim()
    }
    const width = WIDTH.exec(` ${name}`)
    if (width) {
      w = Math.max(1, Math.min(40, Number(width[1])))
      name = ` ${name}`.replace(WIDTH, '').trim()
    }
    let color: DiagramColor | undefined
    const tint = COLOR.exec(` ${name}`)
    const rest = ` ${name}`.replace(COLOR, '').trim()
    if (tint && (rest || line.split(/[ \t]/)[0].toLowerCase() !== tint[1].toLowerCase())) {
      color = tint[1].toLowerCase() as DiagramColor
      name = rest
    }
    const postIt = POST_IT.exec(name)
    const single = SINGLE.exec(name)
    const month = MONTH.exec(name)
    if (month) {
      const label = name.replace(MONTH, '').trim()
      current = { label: label || undefined, boxes: [], boxLines: [], x, y, w: DIAGRAM_MONTH_WIDTH, month: { year: Number(month[1]), month: Number(month[2]), marks: new Map(), ...(month[3] ? { marker: true as const } : {}) }, line: number, end: number }
      groups.push(current)
      return
    }
    const chart = CHART.exec(name)
    if (chart) {
      const label = name.replace(CHART, '').trim()
      const columns = Math.min(DIAGRAM_GRID_SIDE, Number(chart[1])), rows = Math.min(DIAGRAM_GRID_SIDE, Number(chart[2]))
      current = { label: label || undefined, boxes: [], boxLines: [], x, y, w: CHART_PAD + CHART_BEFORE + columns + CHART_AFTER + CHART_PAD, chart: { columns, rows, series: [] }, line: number, end: number }
      groups.push(current)
      return
    }
    const grid = GRID.exec(name)
    if (grid) {
      const label = name.replace(GRID, '').trim()
      const columns = Math.min(DIAGRAM_GRID_SIDE, Number(grid[1])), rows = Math.min(DIAGRAM_GRID_SIDE, Number(grid[2]))
      current = { label: label || undefined, boxes: [], boxLines: [], x, y, w: columns, grid: { columns, rows, marks: new Map(), ...(grid[3] ? { marker: true as const } : {}) }, line: number, end: number }
      groups.push(current)
      return
    }
    if (!name && x === undefined) { unread.push(number); return }
    const side = Math.max(DIAGRAM_BOX_WIDTH, onColumn(w ?? h ?? DIAGRAM_POST_IT_SIZE))
    const across = diagramBoxWidth(w)
    current = postIt
      ? { label: postIt[1].trim(), boxes: [], boxLines: [], x, y, w: side, h: side, postIt: true, color, line: number, end: number }
      : single
        ? { boxes: [single[1].trim()], boxLines: [number], x, y, w: across, color, line: number, end: number }
        : { label: name || undefined, boxes: [], boxLines: [], x, y, w: across, color, line: number, end: number }
    groups.push(current)
  })

  const frames: Rect[] = []
  for (const group of groups) {
    if (!group.postIt || group.x === undefined || group.y === undefined) continue
    group.x = onColumn(group.x)
    frames.push({ x: group.x, y: group.y, w: group.w, h: group.h! })
  }
  const framed = (x: number, y: number) => frames.some(frame => x >= frame.x && x < frame.x + frame.w && y >= frame.y && y < frame.y + frame.h)

  const reached = new Set(joins.flatMap(join => [key(join.from), key(join.to)]))
  const joined = (group: Group) =>
    (group.label !== undefined && reached.has(key(group.label)))
    || group.boxes.some(box => reached.has(key(box)) || (group.label !== undefined && reached.has(key(`${group.label}.${box}`))))

  const top = title === undefined ? 0 : 3
  let cursorX = 0, cursorY = top, rowBottom = top
  const rects = new Map<Group, Rect>()
  const unplaced = new Set<Group>()
  for (const group of groups) {
    if (group.grid) group.w = group.grid.columns + (group.grid.down ? 1 : 0)
    const h = group.chart
      ? CHART_PAD + (group.label ? 1 : 0) + (group.label && group.chart.down ? 1 : 0) + group.chart.rows + 1 + CHART_PAD
      : group.month
      ? (group.label ? 1 : 0) + (group.month.names ? 1 : 0) + monthWeeks(group.month.year, group.month.month)
      : group.grid
        ? (group.label ? 1 : 0) + (group.grid.across ? gridHeadRows(group.grid.across) : 0) + group.grid.rows + (group.grid.down && group.grid.down.length > group.grid.rows ? 1 : 0)
        : group.h ?? Math.max(1, (group.label ? 1 : 0) + group.boxes.length)
    if (group.x === undefined || group.y === undefined) {
      unplaced.add(group)
      if (cursorX > 0 && cursorX + group.w > DIAGRAM_FLOW_COLUMNS) {
        cursorX = 0
        cursorY = rowBottom + GUTTER
      }
      group.x ??= cursorX
      group.y ??= cursorY
      cursorX = nextStep(group.x + group.w + GUTTER)
      rowBottom = Math.max(rowBottom, group.y + h)
    } else if (!group.postIt && !framed(group.x, group.y) && joined(group)) {
      group.x = onStep(group.x)
    }
    rects.set(group, { x: group.x, y: group.y, w: group.w, h })
  }

  if (options.room !== undefined) wrapGroups(groups, rects, options.room)

  const boxes: DiagramBox[] = []
  const days: DiagramDay[] = []
  const charts: DiagramChart[] = []
  const postIts: DiagramPostIt[] = []
  const named = new Map<string, Rect>()
  const headed = new Map<Rect, string>()
  for (const group of groups) {
    const rect = rects.get(group)!
    if (group.postIt) {
      postIts.push(group.color ? { text: group.label!, ...rect, color: group.color } : { text: group.label!, ...rect })
      labels.push({ text: group.label!, x: rect.x + 1, y: rect.y + 1, w: Math.max(1, rect.w - 2) })
      if (!named.has(key(group.label!))) named.set(key(group.label!), rect)
      continue
    }
    if (group.chart) {
      let top = rect.y + CHART_PAD
      if (group.label) {
        labels.push({ text: group.label, x: rect.x + CHART_PAD, y: top, w: rect.w - CHART_PAD * 2 })
        if (!named.has(key(group.label))) named.set(key(group.label), rect)
        top += 1 + (group.chart.down ? 1 : 0)
      }
      charts.push({ ...chartLayout(group.chart, rect.x + CHART_PAD + CHART_BEFORE, top), frame: rect })
      continue
    }
    let y = rect.y
    if (group.label) {
      labels.push({ text: group.label, x: rect.x, y, w: rect.w })
      if (!named.has(key(group.label))) named.set(key(group.label), rect)
      headed.set(rect, group.label)
      y++
    }
    if (group.month) {
      if (group.month.names) {
        group.month.names.forEach((text, column) => days.push({ text, x: rect.x + column, y, name: true }))
        y++
      }
      const { first, count } = monthShape(group.month.year, group.month.month)
      for (let day = 1; day <= count; day++) {
        const at = first + day - 1
        const place = { text: String(day), x: rect.x + at % DIAGRAM_MONTH_WIDTH, y: y + Math.floor(at / DIAGRAM_MONTH_WIDTH) }
        const color = group.month.marks.get(day)
        days.push(color ? { ...place, color, ...(group.month.marker ? { marker: true as const } : {}) } : place)
      }
      continue
    }
    if (group.grid) {
      const { columns, rows, marks, across, down } = group.grid
      const left = rect.x + (down ? 1 : 0)
      if (across) {
        const tall = gridHeadRows(across)
        across.forEach((text, column) => {
          const worn = Array.from({ length: rows }, (_, row) => marks.has(`${column + 1}:${row + 1}`)).some(Boolean)
          if (tall > 1) {
            days.push(worn ? { text, x: left + column, y: y + tall - 1, name: true, slant: true } : { text, x: left + column, y: y + tall - 1, slant: true })
            return
          }
          const head: DiagramDay = worn ? { text, x: left + column, y, name: true, head: true } : { text, x: left + column, y, head: true }
          if (column > 0) head.shared = { left: true }
          days.push(head)
        })
        y += tall
      }
      const lined = !!down && down.length > rows
      down?.forEach((text, row) => days.push(lined ? { text, x: rect.x, y: y + row, name: true, row: true, edge: true } : { text, x: rect.x, y: y + row, name: true, row: true }))
      for (let column = 1; column <= columns; column++) {
        for (let row = 1; row <= rows; row++) {
          const color = marks.get(`${column}:${row}`)
          if (color) days.push({ text: '', x: left + column - 1, y: y + row - 1, color, ...(group.grid.marker ? { marker: true as const } : {}) })
        }
      }
      continue
    }
    for (const [index, text] of group.boxes.entries()) {
      const color = group.tints?.[index] ?? group.color
      boxes.push(color ? { text, x: rect.x, y, w: rect.w, color } : { text, x: rect.x, y, w: rect.w })
      const box = { x: rect.x, y, w: rect.w, h: 1 }
      if (!named.has(key(text))) named.set(key(text), group.label ? box : rect)
      if (group.label && !named.has(key(`${group.label}.${text}`))) named.set(key(`${group.label}.${text}`), box)
      y++
    }
  }

  const overlaps = (a: DiagramBox, b: DiagramBox) => a.x < b.x + b.w && b.x < a.x + a.w
  for (const box of boxes) {
    const shared: Partial<Record<DiagramEdge, true>> = {}
    for (const other of boxes) {
      if (other === box) continue
      if (other.y === box.y - 1 && overlaps(box, other)) shared.top = true
      if (other.y === box.y + 1 && overlaps(box, other)) shared.bottom = true
      if (other.y === box.y && other.x + other.w === box.x) shared.left = true
      if (other.y === box.y && box.x + box.w === other.x) shared.right = true
    }
    if (Object.keys(shared).length) box.shared = shared
  }

  const marked = days.filter(day => day.color && !day.marker)
  for (const day of marked) {
    const shared: Partial<Record<DiagramEdge, true>> = {}
    for (const other of marked) {
      if (other.x === day.x && other.y === day.y - 1) shared.top = true
      if (other.x === day.x && other.y === day.y + 1) shared.bottom = true
      if (other.y === day.y && other.x === day.x - 1) shared.left = true
      if (other.y === day.y && other.x === day.x + 1) shared.right = true
    }
    if (Object.keys(shared).length) day.shared = shared
  }

  const nameMiddle = (rect: Rect): number | undefined => {
    const name = headed.get(rect)
    const width = name === undefined ? undefined : measure?.(name)
    if (width === undefined || !Number.isFinite(width)) return undefined
    return rect.x + Math.max(0.5, Math.min(rect.w - 0.5, Math.round(width) / 2))
  }
  const ends = joins.map(join => ({
    join,
    a: named.get(key(join.reverse ? join.to : join.from)),
    b: named.get(key(join.reverse ? join.from : join.to)),
  }))
  const stems = new Map<Rect, number>()
  for (const { a, b } of ends) {
    if (!a || !b || a === b || stems.has(a) || a.y + a.h > b.y) continue
    const left = Math.max(a.x, b.x), right = Math.min(a.x + a.w, b.x + b.w)
    const into = nameMiddle(b)
    if (right > left && into !== undefined) stems.set(a, Math.min(right - 0.5, Math.max(left + 0.5, into)))
  }
  const lines: DiagramLine[] = []
  const written: DiagramJoin[] = []
  const solids = [...rects].filter(([group]) => !group.postIt).map(([, rect]) => rect)
  for (const { join, a, b } of ends) {
    if (!a || !b || a === b) { unread.push(join.line); continue }
    const others = solids.filter(rect => rect !== a && rect !== b)
    lines.push({ segments: around(route(a, b, others, nameMiddle, stems.get(a)), a, b, others), arrow: join.arrow })
    written.push({ line: join.line, from: join.from, to: join.to })
  }

  let columns = 0, rows = 0
  for (const rect of rects.values()) {
    columns = Math.max(columns, rect.x + rect.w)
    rows = Math.max(rows, rect.y + rect.h)
  }
  if (title !== undefined) {
    labels.unshift({ text: title, x: 0, y: 0, w: Math.max(columns, DIAGRAM_BOX_WIDTH), title: true })
    columns = Math.max(columns, DIAGRAM_BOX_WIDTH)
    rows = Math.max(rows, 1)
  }
  for (const line of lines) for (const s of line.segments) {
    columns = Math.max(columns, Math.ceil(Math.max(s.x1, s.x2)))
    rows = Math.max(rows, Math.ceil(Math.max(s.y1, s.y2)))
  }
  const kinds = (group: Group): DiagramGroup['kind'] => group.postIt ? 'post-it' : group.month ? 'month' : group.grid ? 'grid' : group.chart ? 'chart' : group.label === undefined ? 'box' : 'stack'
  const sources: DiagramGroup[] = groups.map(group => ({
    kind: kinds(group), line: group.line, end: group.end,
    ...(group.label === undefined ? {} : { name: group.label }),
    boxes: group.boxes.map((text, index) => {
      const color = group.tints?.[index]
      return color ? { text, line: group.boxLines[index], color } : { text, line: group.boxLines[index] }
    }),
    ...rects.get(group)!, placed: !unplaced.has(group),
    ...(group.color ? { color: group.color } : {}),
  }))
  return { columns, rows, labels, postIts, boxes, days, charts, lines, groups: sources, joins: written, unread: [...new Set(unread)].sort((p, q) => p - q) }
}

function chartLayout(chart: NonNullable<Group['chart']>, x: number, y: number): Omit<DiagramChart, 'frame'> {
  const values = chart.series.flatMap(series => series.values).filter(Number.isFinite)
  const highest = Math.max(0, ...values)
  const step = highest > 0 ? 10 ** Math.floor(Math.log10(highest)) : 1
  const down = chart.down?.length ? [...chart.down].sort((p, q) => p - q) : [0, Math.ceil(highest / step) * step || 1]
  const low = down[0], high = down[down.length - 1] > low ? down[down.length - 1] : low + 1
  const level = (value: number) => y + chart.rows * (1 - (value - low) / (high - low))
  const along = (index: number, count: number) => x + (count > 1 ? chart.columns * index / (count - 1) : 0)
  const across = chart.across ?? []
  const name = (value: number) => String(Math.round(value * 10) / 10)
  return {
    x, y, w: chart.columns, h: chart.rows,
    across: across.map((text, index) => ({ text, at: along(index, across.length) })),
    down: (chart.down?.length ? down : []).map(value => ({ text: name(value), at: level(value) })),
    series: apart(chart.series.filter(series => series.values.length).map(series => {
      const points = series.values.map((value, index) => ({ x: along(index, series.values.length), y: level(value) }))
      return { color: series.color, points, end: name(series.values[series.values.length - 1]), endAt: points[points.length - 1].y }
    })),
  }
}

const END_GAP = 0.85

function apart<T extends { endAt: number }>(series: T[]): T[] {
  const order = [...series].sort((p, q) => p.endAt - q.endAt)
  const runs: { items: T[]; top: number }[] = []
  for (const item of order) {
    runs.push({ items: [item], top: item.endAt })
    while (runs.length > 1) {
      const last = runs[runs.length - 1], before = runs[runs.length - 2]
      if (before.top + before.items.length * END_GAP <= last.top) break
      const items = [...before.items, ...last.items]
      const middle = items.reduce((sum, each) => sum + each.endAt, 0) / items.length
      runs.splice(-2, 2, { items, top: middle - (items.length - 1) * END_GAP / 2 })
    }
  }
  for (const run of runs) run.items.forEach((item, index) => { item.endAt = run.top + index * END_GAP })
  return series
}

function middle(start: number, end: number): number {
  return (start + end) / 2
}

function route(a: Rect, b: Rect, solids: Rect[], name: (rect: Rect) => number | undefined, stem?: number): DiagramSegment[] {
  const left = Math.max(a.x, b.x), right = Math.min(a.x + a.w, b.x + b.w)
  const upper = Math.max(a.y, b.y), lower = Math.min(a.y + a.h, b.y + b.h)
  if (lower > upper && right <= left) {
    const y = middle(upper, lower)
    return [a.x < b.x ? { x1: a.x + a.w, y1: y, x2: b.x, y2: y } : { x1: a.x, y1: y, x2: b.x + b.w, y2: y }]
  }
  if (right > left && lower > upper) return []
  const down = a.y < b.y
  const from = down ? a.y + a.h : a.y
  const to = down ? b.y : b.y + b.h
  const into = down ? name(b) : undefined
  const out = down ? undefined : name(a)
  const start = down ? stem : undefined
  if (right > left) {
    const x = Math.min(right - 0.5, Math.max(left + 0.5, into ?? out ?? start ?? middle(left, right)))
    return [{ x1: x, y1: from, x2: x, y2: to }]
  }
  if (from === to && left > right) return beside(a, b, middle(right, left))
  return between(out ?? start ?? middle(a.x, a.x + a.w), from, into ?? middle(b.x, b.x + b.w), to, solids)
}

function beside(a: Rect, b: Rect, turn: number): DiagramSegment[] {
  const from = sideRow(a), to = sideRow(b)
  const rightward = a.x < b.x
  return [
    { x1: rightward ? a.x + a.w : a.x, y1: from, x2: turn, y2: from },
    { x1: turn, y1: from, x2: turn, y2: to },
    { x1: turn, y1: to, x2: rightward ? b.x : b.x + b.w, y2: to },
  ]
}

function sideRow(rect: Rect): number {
  return rect.y + Math.floor(rect.h / 2) + 0.5
}

function crosses(segments: DiagramSegment[], rect: Rect): boolean {
  return segments.some(s => Math.min(s.x1, s.x2) < rect.x + rect.w && Math.max(s.x1, s.x2) > rect.x && Math.min(s.y1, s.y2) < rect.y + rect.h && Math.max(s.y1, s.y2) > rect.y)
}

function around(segments: DiagramSegment[], a: Rect, b: Rect, solids: Rect[]): DiagramSegment[] {
  if (!solids.some(rect => crosses(segments, rect))) return segments
  const from = sideRow(a), to = sideRow(b)
  let x = Math.max(a.x + a.w, b.x + b.w) + 1
  for (let tries = 0; tries <= solids.length; tries++) {
    const bracket = [
      { x1: a.x + a.w, y1: from, x2: x, y2: from },
      { x1: x, y1: from, x2: x, y2: to },
      { x1: x, y1: to, x2: b.x + b.w, y2: to },
    ]
    const hit = solids.find(rect => crosses(bracket, rect))
    if (!hit) return bracket
    x = Math.max(x, hit.x + hit.w + 1)
  }
  return segments
}

function between(x1: number, from: number, x2: number, to: number, solids: Rect[]): DiagramSegment[] {
  const paths = turnsBetween(from, to).map(turn => turning(x1, from, x2, to, turn))
  const clear = paths.filter(path => !solids.some(rect => crosses(path, rect)))
  return clear.find(path => !solids.some(rect => runsAlong(path, rect))) ?? clear[0] ?? paths[0]
}

function turnsBetween(from: number, to: number): number[] {
  const centre = middle(from, to)
  const turns = [centre]
  for (let away = 0.5; away < Math.abs(to - from) / 2; away += 0.5) turns.push(centre - away, centre + away)
  return turns
}

function runsAlong(segments: DiagramSegment[], rect: Rect): boolean {
  return segments.some(s => s.y1 === s.y2 && (s.y1 === rect.y || s.y1 === rect.y + rect.h) && Math.min(s.x1, s.x2) < rect.x + rect.w && Math.max(s.x1, s.x2) > rect.x)
}

function turning(x1: number, from: number, x2: number, to: number, turn: number): DiagramSegment[] {
  return [
    { x1, y1: from, x2: x1, y2: turn },
    { x1, y1: turn, x2, y2: turn },
    { x1: x2, y1: turn, x2, y2: to },
  ].filter(s => s.x1 !== s.x2 || s.y1 !== s.y2)
}

function wrapGroups(groups: Group[], rects: Map<Group, Rect>, room: number) {
  const all = groups.map(group => rects.get(group)!)
  if (!all.length || Math.max(...all.map(rect => rect.x + rect.w)) <= room) return
  const frames = groups.filter(group => group.postIt).map(group => rects.get(group)!)
  const frameOf = (rect: Rect) => frames.find(frame => frame !== rect && rect.x >= frame.x && rect.x < frame.x + frame.w && rect.y >= frame.y && rect.y < frame.y + frame.h)
  const units = new Map<Rect, Rect[]>()
  for (const rect of all) {
    const frame = frameOf(rect) ?? rect
    units.set(frame, [...(units.get(frame) ?? []), rect])
  }
  const order = [...units.keys()].sort((a, b) => a.x - b.x || a.y - b.y)
  const strips: { start: number; units: Rect[] }[] = []
  for (const unit of order) {
    const strip = strips[strips.length - 1]
    if (strip && unit.x + unit.w - strip.start <= room) strip.units.push(unit)
    else strips.push({ start: unit.x, units: [unit] })
  }
  if (strips.length < 2) return
  let bottom = 0
  strips.forEach((strip, index) => {
    const pieces = strip.units.flatMap(unit => units.get(unit)!)
    const top = Math.min(...pieces.map(rect => rect.y))
    const dy = index ? bottom + GUTTER - top : 0
    for (const rect of pieces) { rect.x -= strip.start; rect.y += dy }
    bottom = Math.max(bottom, ...pieces.map(rect => rect.y + rect.h))
  })
}
