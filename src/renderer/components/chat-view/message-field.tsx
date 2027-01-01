import './message-field.css'
import { Extension, Node, type Editor, type Range } from '@tiptap/core'
import { Placeholder } from '@tiptap/extensions'
import { Fragment, Slice, type Node as DocNode, type Schema } from '@tiptap/pm/model'
import { EditorState, PluginKey, Selection, TextSelection } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  useEditor,
  useEditorState,
  type ReactNodeViewProps,
} from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { exitSuggestion, Suggestion } from '@tiptap/suggestion'
import { useLayoutEffect, useMemo } from 'react'
import { mentionText, typedMention, withPicked } from '../../lib/mentions'
import { pastesFiles } from '../../lib/pasted-file'
import { EntryName } from './named'

/** What is typed of a mention after its at sign, and where that is in the field. */
export interface OpenMention {
  query: string
  range: Range
}

const MENTION = new PluginKey('mention')

/** The paths that were picked, which show by their names wherever a message that names them is written again. */
const picked = new Set<string>()

/** A file or folder that a message names, by its icon and name. */
function Mention({ node }: ReactNodeViewProps) {
  const path = String(node.attrs.path)
  return (
    <NodeViewWrapper as="span" className="message-mention" title={path} data-testid="chat-mention">
      <EntryName path={path} />
    </NodeViewWrapper>
  )
}

const MentionNode = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({ path: { default: '' } }),
  renderHTML: ({ node }) => ['span', mentionText(String(node.attrs.path))],
  renderText: ({ node }) => mentionText(String(node.attrs.path)),
  addNodeView: () => ReactNodeViewRenderer(Mention, { as: 'span' }),
})

/** Has the keys that start a new line do so, and finds what is typed of a mention. */
const Typing = Extension.create({
  name: 'typing',
  addKeyboardShortcuts() {
    const startLine = () => this.editor.commands.splitBlock()
    return { 'Shift-Enter': startLine, 'Alt-Enter': startLine }
  },
  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: MENTION,
        findSuggestionMatch: ({ $position }) => {
          const before = $position.nodeBefore?.text ?? ''
          const typed = typedMention(before)
          if (typed === null) return null
          const from = $position.pos - before.length + typed.start
          const text = before.slice(typed.start)
          return { range: { from, to: $position.pos }, query: typed.query, text }
        },
      }),
    ]
  },
})

/** The extensions of the field, the same on every render so that the editor keeps them. */
const EXTENSIONS = [
  StarterKit.configure({
    blockquote: false,
    bold: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    dropcursor: false,
    gapcursor: false,
    hardBreak: false,
    heading: false,
    horizontalRule: false,
    italic: false,
    link: false,
    listItem: false,
    listKeymap: false,
    orderedList: false,
    strike: false,
    trailingNode: false,
    underline: false,
  }),
  Placeholder,
  MentionNode,
  Typing,
]

/** How the field writes a line break as text, kept the same so that the editor does not take it as a change. */
const CORE = { clipboardTextSerializer: { blockSeparator: '\n' } }

/** The lines of a text, each a paragraph. */
function linesOf(schema: Schema, text: string): Fragment {
  const { paragraph, mention } = schema.nodes
  return Fragment.from(
    text.split(/\r\n?|\n/).map((line) =>
      paragraph!.create(
        null,
        withPicked(line, picked).map((part) =>
          typeof part === 'string' ? schema.text(part) : mention!.create(part),
        ),
      ),
    ),
  )
}

/** The document of a text. */
function docOf(schema: Schema, text: string): DocNode {
  return schema.topNodeType.create(null, linesOf(schema, text))
}

/** The text in the editor, with a line break between its lines. */
function textOf(editor: Editor): string {
  return editor.getText({ blockSeparator: '\n' })
}

/** Takes what is pasted as the text it is; files are for the page. */
function handlePaste(view: EditorView, event: ClipboardEvent): boolean {
  if (event.clipboardData === null) return false
  if (pastesFiles(event.clipboardData)) return true
  const text = event.clipboardData.getData('text/plain')
  if (text === '') return false
  const { schema, tr } = view.state
  view.dispatch(tr.replaceSelection(new Slice(linesOf(schema, text), 1, 1)).scrollIntoView())
  return true
}

/**
 * Has `focus()` on the field put the caret where it was, as in any field: what
 * can be edited otherwise gets it at its start.
 */
function keepCaret(view: EditorView): void {
  const { dom } = view
  let focuses = false
  dom.focus = (options) => {
    if (focuses) {
      HTMLElement.prototype.focus.call(dom, options)
      return
    }
    focuses = true
    try {
      view.focus()
    } finally {
      focuses = false
    }
  }
}

/** Puts `text` in the field, with the caret at the end and nothing to undo. */
function replaceText(editor: Editor, text: string): void {
  const { view, state } = editor
  const doc = docOf(state.schema, text)
  const selection = Selection.atEnd(doc)
  view.updateState(EditorState.create({ doc, selection, plugins: state.plugins }))
  view.dom.scrollTop = view.dom.scrollHeight
  // `updateState` does not tell Tiptap, so a transaction does.
  view.dispatch(view.state.tr)
}

/**
 * The field a message is written in: plain text, in which the files and
 * folders that were picked show by their names. A `text` other than the one
 * in it takes its place, with the caret at the end and nothing to undo.
 */
export function useMessageField({
  text,
  attributes,
  onText,
}: {
  text: string
  /** The attributes of the field; they are set anew when this is another object. */
  attributes: Record<string, string>
  onText: (text: string) => void
}): Editor {
  const editorProps = useMemo(() => ({ attributes, handlePaste }), [attributes])
  const editor = useEditor({
    extensions: EXTENSIONS,
    editorProps,
    coreExtensionOptions: CORE,
    shouldRerenderOnTransaction: false,
    onUpdate: ({ editor: changed }) => onText(textOf(changed)),
  })

  useLayoutEffect(() => keepCaret(editor.view), [editor])
  useLayoutEffect(() => {
    if (text === textOf(editor)) return
    replaceText(editor, text)
  }, [editor, text])
  return editor
}

/** What is typed of a mention after its at sign, while one is, and `null` otherwise. */
export function useOpenMention(editor: Editor): OpenMention | null {
  return useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const open = MENTION.getState(current.state)
      if (open === undefined || !open.active || open.query === null) return null
      return { query: open.query, range: open.range }
    },
  })
}

/** Puts the file or folder at `path` in the place of what is typed of its mention, with a space on either side. */
export function pickMention({ view }: Editor, { range }: OpenMention, path: string): void {
  picked.add(path)
  const { schema, doc, tr } = view.state
  const before = doc.resolve(range.from).nodeBefore
  const after = doc.resolve(range.to).nodeAfter
  // Agents take an at sign for a mention only after a space.
  const isApart = before === null || /\s$/.test(before.text ?? '')
  const goesOn = /^\s/.test(after?.text ?? '')
  tr.replaceWith(range.from, range.to, [
    ...(isApart ? [] : [schema.text(' ')]),
    schema.nodes.mention!.create({ path }),
    ...(goesOn ? [] : [schema.text(' ')]),
  ])
  const end = tr.mapping.map(range.to) + (goesOn ? 1 : 0)
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView())
  view.focus()
}

/** Types the path of a folder for what is typed of a mention, which goes on with what is in it. */
export function enterFolder({ view }: Editor, { range }: OpenMention, path: string): void {
  const tr = view.state.tr.insertText(`@${path}`, range.from, range.to)
  const end = tr.mapping.map(range.to)
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView())
}

/** Takes what is typed of a mention for words, until another is typed. */
export function leaveMention({ view }: Editor): void {
  exitSuggestion(view, MENTION)
}

/** Whether the arrow up has nowhere left to go in the field. */
export function isAtTop({ view, state: { doc, selection } }: Editor): boolean {
  const isOneLine = doc.childCount === 1 && view.endOfTextblock('up') && view.endOfTextblock('down')
  return isOneLine || selection.to === Selection.atStart(doc).to
}

/** Whether the caret is at the start of the document, with nothing selected. */
export function isAtStart({ state: { doc, selection } }: Editor): boolean {
  return selection.empty && selection.from === Selection.atStart(doc).from
}

/** Whether the caret is on the first visual line of the field. */
export function isOnFirstLine({ view }: Editor): boolean {
  return view.endOfTextblock('up')
}

/** Whether the caret is on the last visual line of the field. */
export function isOnLastLine({ view }: Editor): boolean {
  return view.endOfTextblock('down')
}
