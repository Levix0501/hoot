import { lazy, Suspense, type Ref } from 'react'
import { cn } from '../../lib/utils'

export interface DescriptionEditorHandle {
  /** Puts the keyboard focus at the start of the description, or at its end. */
  focus(at?: 'start' | 'end'): void
  /** Hands on what was typed and not handed on yet, returning the current Markdown when mounted. */
  flush(): string | undefined
  /**
   * Adds the pictures and videos among `files` as dropping them would (see
   * `mediaPlaceId`): at `point`, a place in the window over the description,
   * else at its end. Other files are left out, as when dropped. Returns
   * whether any was added.
   */
  addFiles(files: File[], point?: { x: number; y: number }): boolean
}

export interface DescriptionEditorProps {
  /** What the editor starts with; later changes to it are not shown. */
  markdown: string
  onChange(markdown: string): void
  /** Called immediately when the editor transitions between empty and non-empty content. */
  onEmptyChange?(empty: boolean): void
  placeholder?: string
  ariaLabel?: string
  /** Whether Esc takes the focus out of the editor, instead of reaching the dialog it is in. */
  escapeBlurs?: boolean
  /** Whether the block under the pointer shows its handle (+ and the grip that drags it) at its left. */
  blockHandle?: boolean
  /**
   * The issue or the project whose computer keeps the pictures and videos
   * added to the description, by its id, or `null` for this computer;
   * without it, none can be added. Only read when the editor is made.
   */
  mediaPlaceId?: number | null
  /** Classes of the element around the editor; `[&_.tiptap]:` ones reach the editor itself. */
  className?: string
  testId: string
  ref?: Ref<DescriptionEditorHandle>
}

/** The editor itself, with notra-editor, which is loaded the first time a description shows. */
const NotraDescription = lazy(() => import('./description-notra'))

/**
 * An issue's description, edited in place as Linear's are, in notra-editor:
 * formatted as it is typed (`# `, `- `, `[ ] ` and the like), with a `/`
 * menu of blocks and a toolbar over selected text, and pictures and videos
 * pasted, dropped or picked, and kept as GitHub Flavored Markdown (see
 * `issueMediaReference`). What is typed is handed to `onChange` as Markdown once
 * typing pauses, when the editor loses the focus or goes away, and before an
 * issue is sent to an agent; never just for showing the description.
 */
export function DescriptionEditor(props: DescriptionEditorProps) {
  return (
    <Suspense fallback={<div className={cn('min-w-0', props.className)} />}>
      <NotraDescription {...props} />
    </Suspense>
  )
}
