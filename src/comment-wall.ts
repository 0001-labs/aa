import { momentLabel, mentionsIn, type Comment, type CommentPerson } from './comments'
import { avatar } from './comments-view'
import { createEditor, type Editor, type EditorOptions } from './editor'
import { iconElement } from './icons'
import { createMentionMenu } from './mentions'
import { word } from './words'

export type CommentWallStore = {
  subscribe(receive: (comments: readonly Comment[]) => void): () => void
  me?: CommentPerson
  renderAvatar?(person: CommentPerson): HTMLElement
  add(body: string, mentions: readonly CommentPerson[]): Promise<unknown>
  canEditComment?(comment: Comment): boolean
  edit?(commentId: string, body: string): Promise<unknown>
  remove?(commentId: string): Promise<unknown>
  react?(commentId: string, emoji: string): Promise<unknown>
  people?(): readonly CommentPerson[]
}

export type CommentWallOptions = {
  store: CommentWallStore
  readOnly?: () => boolean
  placeholder?: string
  editor?: Omit<EditorOptions, 'value' | 'readOnly' | 'onChange' | 'onSubmit' | 'comments' | 'sourceComments'>
}

export type CommentWall = {
  readonly comments: readonly Comment[]
  focus(): void
  destroy(): void
}

export function createCommentWall(host: HTMLElement, options: CommentWallOptions): CommentWall {
  const { store } = options
  const doc = host.ownerDocument
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => Object.assign(doc.createElement(tag), { className })
  const canWrite = () => !!store.me && !(options.readOnly?.() ?? false)
  const people = () => store.people?.() ?? []
  const editors = new Set<Editor>()
  const cleanups: (() => void)[] = []
  let comments: readonly Comment[] = []
  let editing: string | null = null
  let sending = false

  host.classList.add('aa-ui', 'aa-wall')
  const composer = el('form', 'aa-wall-composer')
  const field = el('div', 'aa-wall-field')
  const send = el('button', 'ds-button ds-button--icon aa-wall-send')
  send.type = 'submit'; send.dataset.tooltip = word('Comment'); send.setAttribute('aria-label', word('Comment')); send.setAttribute('aria-keyshortcuts', 'Meta+Enter Control+Enter')
  send.append(iconElement('send'))
  composer.append(field, send)
  const list = el('ol', 'aa-wall-list')
  host.append(composer, list)

  const draft = createEditor(field, {
    ...options.editor,
    placeholder: options.placeholder ?? word('Comment'),
    onChange: () => { send.disabled = !draft.value.trim() || sending },
    onSubmit: () => post(),
  })
  editors.add(draft)
  send.disabled = true
  const personMark = (person: CommentPerson) => store.renderAvatar?.(person) ?? avatar(person)
  const detachMentions = createMentionMenu(draft, () => people().map(person => ({
    label: person.name, text: `@${person.name}`, kind: 'person' as const, colour: person.colour, renderAvatar: () => personMark(person),
  })))
  cleanups.push(detachMentions)

  const post = async () => {
    const body = draft.value.trim()
    if (!body || sending || !canWrite()) return
    sending = true; send.disabled = true
    try {
      await store.add(body, mentionsIn(body, people()))
      draft.value = ''
    } finally {
      sending = false; send.disabled = !draft.value.trim()
    }
  }
  composer.addEventListener('submit', event => { event.preventDefault(); void post() })

  const body = (comment: Comment, editable: boolean): { node: HTMLElement; editor: Editor } => {
    const node = el('div', 'aa-wall-body')
    const editor = createEditor(node, { ...options.editor, value: comment.body, readOnly: !editable, onSubmit: editable ? () => save(comment, editor) : undefined })
    editors.add(editor)
    return { node, editor }
  }

  const save = async (comment: Comment, editor: Editor) => {
    const text = editor.value.trim()
    if (!text || !store.edit) return
    await store.edit(comment.id, text)
    editing = null
    paint()
  }

  const action = (label: string, run: () => void) => {
    const button = el('button', 'ds-button ds-button--secondary')
    button.type = 'button'; button.textContent = word(label)
    button.addEventListener('click', event => { event.preventDefault(); run() })
    return button
  }

  const entry = (comment: Comment): HTMLLIElement => {
    const item = el('li', 'aa-wall-entry')
    item.dataset.comment = comment.id
    const meta = el('div', 'aa-comment-meta')
    const name = el('span', 'aa-comment-author'); name.textContent = comment.author.name
    const time = el('time', 'aa-comment-time')
    time.dateTime = new Date(comment.createdAt).toISOString()
    time.textContent = momentLabel(comment.createdAt)
    time.dataset.tooltip = new Date(comment.createdAt).toLocaleString()
    meta.append(personMark(comment.author), name, time)
    if (comment.editedAt) { const edited = el('span', 'aa-comment-time'); edited.textContent = word('Edited'); meta.append(edited) }
    const own = !!store.me && comment.author.id === store.me.id && canWrite()
    const isEditing = editing === comment.id
    const { node, editor } = body(comment, isEditing)
    item.append(meta, node)
    const actions = el('div', 'aa-wall-actions')
    if (isEditing) {
      actions.append(action('Save', () => void save(comment, editor)), action('Cancel', () => { editing = null; paint() }))
    } else if (own) {
      if (store.edit && (store.canEditComment?.(comment) ?? true)) actions.append(action('Edit', () => { editing = comment.id; paint() }))
      if (store.remove) actions.append(action('Delete', () => void store.remove!(comment.id)))
    }
    for (const reaction of comment.reactions ?? []) {
      const chip = el('button', 'ds-button ds-button--secondary aa-wall-reaction')
      chip.type = 'button'; chip.textContent = `${reaction.emoji} ${reaction.count}`
      chip.setAttribute('aria-pressed', String(reaction.reacted)); chip.dataset.tooltip = reaction.names.join(', ')
      chip.disabled = !store.react || !canWrite()
      chip.addEventListener('click', () => void store.react?.(comment.id, reaction.emoji))
      actions.append(chip)
    }
    if (actions.childElementCount) item.append(actions)
    return item
  }

  const paint = () => {
    for (const editor of editors) if (editor !== draft) { editor.destroy(); editors.delete(editor) }
    composer.hidden = !canWrite()
    list.replaceChildren(...[...comments].sort((a, b) => b.createdAt - a.createdAt).map(entry))
  }

  cleanups.push(store.subscribe(next => { comments = next; paint() }))

  return {
    get comments() { return comments },
    focus: () => draft.focus(),
    destroy: () => {
      for (const cleanup of cleanups) cleanup()
      for (const editor of editors) editor.destroy()
      editors.clear()
      host.classList.remove('aa-ui', 'aa-wall')
      composer.remove(); list.remove()
    },
  }
}
