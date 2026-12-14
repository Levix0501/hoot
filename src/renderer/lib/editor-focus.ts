import type { EditorFocusOptions, EditorViewState } from '@pierre/diffs/edit'

/**
 * How a file's editor takes the keyboard focus, as when its file opens with
 * a double click: at its caret, or, with none yet, at the start of the
 * file, as a file just opened has none. Without a caret, the editor would
 * take no typing until a click or an arrow key gave it one.
 */
export function editorFocusOptions({ selections }: EditorViewState): EditorFocusOptions {
  return selections !== undefined && selections.length > 0
    ? { preventScroll: true }
    : { preventScroll: true, lineNumber: 1 }
}
