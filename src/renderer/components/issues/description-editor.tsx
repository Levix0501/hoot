import { useSyncExternalStore, type Ref } from 'react'
import { cn } from '../../lib/utils'

export interface DescriptionEditorHandle {
  /**
   * Puts the keyboard focus at the start of the description, at its end, or,
   * without a scroll, at a place in the window that is over it.
   */
  focus(at?: 'start' | 'end' | { x: number; y: number }): void
  /** Hands on what was typed and not handed on yet, returning the current Markdown when mounted. */
  flush(): string | undefined
  /**
   * Adds files and folders of this computer's: pictures and videos as
   * dropping them does (see `mediaPlaceId`), and anything else by its path,
   * as code, for an agent to find it by. They go at a place in the window
   * that is over the description, or where the caret is, else at its end,
   * and the keyboard goes on after them. Returns whether any was added: none
   * is that has no path, as a file on the clipboard alone.
   */
  addFiles(files: File[], at?: { x: number; y: number } | 'caret'): boolean
}

export interface DescriptionEditorProps {
  /** What the editor starts with; later changes to it are not shown. */
  markdown: string
  onChange(markdown: string): void
  /** Called immediately when the editor transitions between empty and non-empty content. */
  onEmptyChange?(empty: boolean): void
  /** Called once what the editor starts with shows, its pictures and videos in the sizes they take as they load. */
  onShown?(): void
  placeholder?: string
  ariaLabel?: string
  /** Whether the keyboard goes to the end of the description once the editor is there. */
  autoFocus?: boolean
  /** Whether Esc takes the focus out of the editor, instead of reaching the dialog it is in. */
  escapeBlurs?: boolean
  /** Whether the block under the pointer shows its handle (+ and the grip that drags it) at its left. */
  blockHandle?: boolean
  /** Whether its text is as large as on a page of its own, rather than as the interface's. */
  large?: boolean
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

/** The module of the editor itself, with notra-editor, once it is loaded. */
let notra: typeof import('./description-notra') | null = null
let loading: Promise<void> | undefined

/**
 * Loads the editor, as the window does ahead of the first description, which
 * then shows whole at once. Not with `lazy`: React goes on showing what
 * stands in for a component it had to wait for, however briefly, for 300 ms.
 */
export function loadDescriptionEditor(): Promise<void> {
  loading ??= import('./description-notra').then((module) => {
    notra = module
  })
  return loading
}

/** Calls `onLoaded` once the editor is loaded, which happens once. */
function whenLoaded(onLoaded: () => void): () => void {
  if (notra === null) void loadDescriptionEditor().then(onLoaded)
  return () => undefined
}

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
  useSyncExternalStore(whenLoaded, () => notra)
  if (notra !== null) return <notra.default {...props} />
  return (
    <div className={cn('min-w-0', props.className)}>
      {/* As tall as the editor is at least, so that what is under it stays where it is. */}
      <div className="tiptap" />
    </div>
  )
}
