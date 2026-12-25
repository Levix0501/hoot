import { history, undo } from '@tiptap/pm/history'
import { Schema, type Node } from '@tiptap/pm/model'
import { EditorState, NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import { caretAfterMedia } from './added-media'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    rule: { group: 'block' },
    image: { group: 'block', attrs: { width: { default: null } } },
    video: { group: 'block' },
    text: {},
  },
})
const line = (text: string): Node =>
  schema.node('paragraph', null, text === '' ? [] : [schema.text(text)])
const image = schema.node('image')

/** An editor's state with `blocks`, which history and `caretAfterMedia` are part of. */
const editing = (...blocks: Node[]): EditorState =>
  EditorState.create({
    doc: schema.node('doc', null, blocks),
    plugins: [history(), new Plugin({ appendTransaction: caretAfterMedia })],
  })

/** Adds `media` at `position` and selects it, as notra-editor does with one pasted, dropped or picked. */
const add = (state: EditorState, position: number, media: Node = image): EditorState => {
  const tr = state.tr.insert(position, media)
  return state.apply(tr.setSelection(NodeSelection.create(tr.doc, position)))
}

/** Types over what is selected, or where the caret is. */
const type = (state: EditorState, text: string): EditorState =>
  state.apply(state.tr.insertText(text))

/** What each block says, or its kind. */
const blocks = ({ doc }: EditorState): string[] =>
  doc.children.map((node) => (node.isTextblock ? node.textContent : node.type.name))

describe('caretAfterMedia', () => {
  it('goes on in a new paragraph after what is added at the end', () => {
    for (const media of [image, schema.node('video')]) {
      const state = add(editing(line('One')), 5, media)
      expect(blocks(state)).toEqual(['One', media.type.name, ''])
      expect(blocks(type(state, 'typed'))).toEqual(['One', media.type.name, 'typed'])
    }
  })

  it('goes on at the start of the paragraph after it, adding none', () => {
    const state = add(editing(line('One'), line('Two')), 5)
    expect(blocks(state)).toEqual(['One', 'image', 'Two'])
    expect(blocks(type(state, 'typed '))).toEqual(['One', 'image', 'typed Two'])
  })

  it('goes on in a new paragraph before what is not one', () => {
    const state = add(editing(line('One'), schema.node('rule')), 5)
    expect(blocks(type(state, 'typed'))).toEqual(['One', 'image', 'typed', 'rule'])
  })

  it('is undone together with what is added', () => {
    let state = add(editing(line('One')), 5)
    undo(state, (tr) => {
      state = state.apply(tr)
    })
    expect(blocks(state)).toEqual(['One'])
  })

  it('leaves selected what was there before', () => {
    const start = editing(line('One'), image)
    const clicked = start.apply(start.tr.setSelection(NodeSelection.create(start.doc, 5)))
    expect(clicked.selection).toBeInstanceOf(NodeSelection)

    const resized = clicked.apply(clicked.tr.setNodeAttribute(5, 'width', 200))
    expect(resized.selection).toBeInstanceOf(NodeSelection)
    expect(blocks(resized)).toEqual(['One', 'image'])

    const moving = clicked.tr.delete(5, 6).insert(0, image)
    const moved = clicked.apply(moving.setSelection(NodeSelection.create(moving.doc, 0)))
    expect(moved.selection).toBeInstanceOf(NodeSelection)
    expect(blocks(moved)).toEqual(['image', 'One'])
  })

  it('leaves selected what undo brings back', () => {
    const start = editing(line('One'), image)
    const clicked = start.apply(start.tr.setSelection(NodeSelection.create(start.doc, 5)))
    let state = clicked.apply(clicked.tr.deleteSelection())
    expect(blocks(state)).toEqual(['One'])
    undo(state, (tr) => {
      state = state.apply(tr)
    })
    expect(blocks(state)).toEqual(['One', 'image'])
    expect(state.selection).toBeInstanceOf(NodeSelection)
  })

  it('leaves alone what comes without the user', () => {
    const start = editing(line('One'))
    const tr = start.tr.insert(5, image).setMeta('addToHistory', false)
    const state = start.apply(tr.setSelection(NodeSelection.create(tr.doc, 5)))
    expect(blocks(state)).toEqual(['One', 'image'])
    expect(state.selection).not.toBeInstanceOf(TextSelection)
  })
})
