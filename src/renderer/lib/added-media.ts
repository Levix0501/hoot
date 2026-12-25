import { Extension } from '@tiptap/core'
import { isHistoryTransaction } from '@tiptap/pm/history'
import {
  NodeSelection,
  Plugin,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'

/** The nodes of notra-editor's that show a picture or a video. */
const MEDIA: ReadonlySet<string> = new Set(['image', 'video'])

/** How many pictures and videos there are in a document. */
function mediaIn({ doc }: EditorState): number {
  let count = 0
  doc.descendants((node) => {
    if (MEDIA.has(node.type.name)) count += 1
  })
  return count
}

/**
 * Moves the caret on once `transactions` added a picture or a video, which
 * notra-editor leaves selected, so that whatever is typed next would replace
 * it: to the start of the paragraph after it, or of a new one where none
 * follows. `null` where nothing was added: one that is moved, resized,
 * clicked or brought back by undo stays selected.
 */
export function caretAfterMedia(
  transactions: readonly Transaction[],
  before: EditorState,
  after: EditorState,
): Transaction | null {
  const { selection, schema } = after
  if (!(selection instanceof NodeSelection) || !MEDIA.has(selection.node.type.name)) return null
  // Nor what is no edit of the user's, such as the new text of a file that changed on disk.
  const edited = transactions.every(
    (each) => !isHistoryTransaction(each) && each.getMeta('addToHistory') !== false,
  )
  if (!edited || mediaIn(after) <= mediaIn(before)) return null
  const { tr } = after
  const { $to } = selection
  const paragraph = schema.nodes.paragraph!
  if ($to.nodeAfter?.type !== paragraph) tr.insert($to.pos, paragraph.create())
  return tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1)).scrollIntoView()
}

/**
 * Brings the caret back into view once the picture or the video before it
 * loads, which takes its size only then and pushes the caret down.
 */
function followMedia(view: EditorView): { destroy(): void } {
  const listening = new AbortController()
  const onSized = ({ target }: Event) => {
    if (!view.hasFocus() || !(target instanceof Element)) return
    const { node } = view.domAtPos(view.state.selection.from)
    const block = node instanceof Element ? node : node.parentElement
    if (block?.previousElementSibling?.contains(target) !== true) return
    view.dispatch(view.state.tr.scrollIntoView())
  }
  // On their way down, as they do not go up.
  const options = { capture: true, signal: listening.signal }
  view.dom.addEventListener('load', onSized, options)
  view.dom.addEventListener('loadedmetadata', onSized, options)
  return { destroy: () => listening.abort() }
}

/** Lets the user type on after a picture or a video they add: see `caretAfterMedia`. */
export const CaretAfterMedia = Extension.create({
  name: 'caretAfterMedia',
  addProseMirrorPlugins: () => [
    new Plugin({ appendTransaction: caretAfterMedia, view: followMedia }),
  ],
})
