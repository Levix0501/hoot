import 'notra-editor/styles.css'
import '../files/markdown-editor.css'
import './description-editor.css'
import { Extension, type JSONContent } from '@tiptap/core'
import { Selection, type EditorState } from '@tiptap/pm/state'
import { useEditor, type Editor } from '@tiptap/react'
import { NotraEditorView, createNotraExtensions, markdownFeatures } from 'notra-editor'
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { messages } from '../../../shared/i18n/messages'
import { issueMediaNameOf, issueMediaPathType, issueMediaUrl } from '../../../shared/issue-media'
import { browserLink } from '../../../shared/links'
import { CaretAfterMedia } from '../../lib/added-media'
import { api } from '../../lib/api'
import { editorDictionary, useEditorLanguage } from '../../lib/editor-language'
import { useMessages } from '../../lib/messages'
import { toast } from '../../lib/toast'
import { cn } from '../../lib/utils'
import { onFlushIssueEdits } from '../../store/app-store'
import type { DescriptionEditorProps } from './description-editor'
import { openLink } from './markdown'

/** How long typing pauses before what was typed is handed on. */
const SETTLE_MS = 300

/** How long a description counts as not shown yet for its pictures and videos, which take their sizes as they load. */
const SIZES_MS = 200

/**
 * What a description holds: what GitHub Flavored Markdown keeps, without
 * underlines, which it cannot keep, and with pictures and videos on the
 * computer of the issue (see `mediaPlaceId`).
 */
const FEATURES = { ...markdownFeatures, underline: false, image: false }
const FEATURES_WITH_MEDIA = { ...markdownFeatures, underline: false, video: true }

/** The schemes of the addresses of pictures and videos shown as they are: on the web, or in the address itself. */
const SHOWN_SCHEMES: ReadonlySet<string> = new Set(['http:', 'https:', 'data:', 'blob:'])

/**
 * The address a picture or a video of a description shows from: one on the
 * computer of `placeId`, kept there or by its path there, from that
 * computer (see `issueMediaUrl`), and one on the web as it is. Nothing else
 * shows.
 */
function mediaUrl(placeId: number | null, src: string): string {
  const name = issueMediaNameOf(src)
  if (name !== null) return issueMediaUrl(placeId, name)
  if (issueMediaPathType(src) !== null) return issueMediaUrl(placeId, src)
  const scheme = /^[A-Za-z][A-Za-z\d+.-]*:/.exec(src)?.[0].toLowerCase()
  if (scheme !== undefined && SHOWN_SCHEMES.has(scheme)) return src
  if (src.startsWith('//')) return `https:${src}`
  throw new Error(messages().issues.notShown(src))
}

/** What notra-editor is made with for a description whose pictures and videos are on the computer of `placeId`. */
function mediaOptions(placeId: number | null) {
  return {
    features: FEATURES_WITH_MEDIA,
    uploadImage: (file: File) => addMedia(placeId, file),
    uploadVideo: (file: File) => addMedia(placeId, file),
    resolveImageUrl: (src: string) => mediaUrl(placeId, src),
    resolveVideoUrl: (src: string) => mediaUrl(placeId, src),
  }
}

/**
 * Adds a picture or a video pasted, dropped or picked into a description of
 * an issue on the computer of `placeId` (see `addIssueMedia`), and gives
 * what the description shows it from: a file on this computer, for an
 * issue of this one, where it is, by its path; one pasted, or for another
 * computer, a copy kept there. Or says why it is not added.
 */
async function addMedia(placeId: number | null, file: File): Promise<string> {
  const source = api.pathForFile(file)
  // Only what is in no file is read here: a picture pasted from the clipboard.
  const bytes = source === '' ? new Uint8Array(await file.arrayBuffer()) : null
  const result = await api.addIssueMedia(placeId, file.type, bytes, source)
  if (result.kind === 'added') return result.reference
  const { couldNotAddPicture, couldNotAddVideo } = messages().issues
  toast.error(file.type.startsWith('video/') ? couldNotAddVideo : couldNotAddPicture, {
    description: result.message,
  })
  throw new Error(result.message)
}

/** What notra-editor's handling of pasted and dropped files (Tiptap's FileHandler) is made with. */
interface FileHandling {
  allowedMimeTypes?: string[]
  onDrop?: (editor: Editor, files: File[], position: number) => void
}

/** How the editor takes files dropped on it; `null` where it takes none (without `mediaPlaceId`). */
function fileHandling(editor: Editor): FileHandling | null {
  const handler = editor.extensionManager.extensions.find(
    (extension) => extension.name === 'fileHandler',
  )
  return handler === undefined ? null : (handler.options as FileHandling)
}

/** Puts the keyboard at the start of an editor's document, at its end, or at a place in the window. */
function focusAt(editor: Editor, at: 'start' | 'end' | { x: number; y: number }): void {
  // Not with the focus command, which waits for the next frame: keys typed meanwhile would go astray.
  const { state, view } = editor
  const { doc, schema, tr } = state
  if (typeof at === 'object') {
    const position = view.posAtCoords({ left: at.x, top: at.y })?.pos ?? 0
    view.dispatch(tr.setSelection(Selection.near(doc.resolve(position))))
    view.focus()
    return
  }
  if (at === 'end' && doc.lastChild?.type !== schema.nodes.paragraph) {
    // At the end of what does not end in a paragraph, such as a list, a
    // picture or a video, on a line of its own after it, which is no edit
    // to undo and, left empty, none of the Markdown.
    tr.insert(doc.content.size, schema.nodes.paragraph!.create()).setMeta('addToHistory', false)
  }
  const selection = at === 'end' ? Selection.atEnd(tr.doc) : Selection.atStart(tr.doc)
  view.dispatch(tr.setSelection(selection).scrollIntoView())
  view.focus()
}

/** Whether a picture or a video has the size it takes as it loads. */
const hasSize = (media: HTMLImageElement | HTMLVideoElement): boolean =>
  media instanceof HTMLVideoElement ? media.readyState > 0 : media.naturalWidth > 0

/**
 * Calls `onSized` once the pictures and videos in `element` have their
 * sizes, at once where they do, and after `SIZES_MS` at the latest. Returns
 * what calls it off.
 */
function whenSized(element: HTMLElement, onSized: () => void): () => void {
  const media = element.querySelectorAll<HTMLImageElement | HTMLVideoElement>('img, video')
  const waiting = new Set<EventTarget | null>([...media].filter((each) => !hasSize(each)))
  const listening = new AbortController()
  const end = () => {
    listening.abort()
    clearTimeout(timer)
    onSized()
  }
  const timer = setTimeout(end, SIZES_MS)
  if (waiting.size === 0) end()
  // On their way down, as they do not go up.
  for (const type of ['load', 'loadedmetadata', 'error']) {
    element.addEventListener(
      type,
      ({ target }) => {
        waiting.delete(target)
        if (waiting.size === 0) end()
      },
      { capture: true, signal: listening.signal },
    )
  }
  return () => {
    listening.abort()
    clearTimeout(timer)
  }
}

/** Where a document goes on at its end: in its last line where that is blank, else after it. */
function endOf({ doc, schema }: EditorState): number {
  const last = doc.lastChild
  const blank = last?.type === schema.nodes.paragraph && last?.childCount === 0
  return blank ? doc.content.size - 1 : doc.content.size
}

/** A path as code, in an editor's document. */
const pathNode = (path: string) => ({ type: 'text', text: path, marks: [{ type: 'code' }] })

/**
 * Writes paths as code into an editor's document: in the text at `position`,
 * with a space between each and what is beside it, or for `null` at its end,
 * each on a line of its own.
 */
function insertPaths(editor: Editor, paths: readonly string[], position: number | null): void {
  const insert = (at: number, content: JSONContent[]) =>
    editor.chain().insertContentAt(at, content).scrollIntoView().run()
  if (position === null) {
    insert(
      endOf(editor.state),
      paths.map((path) => ({ type: 'paragraph', content: [pathNode(path)] })),
    )
    return
  }
  const space = { type: 'text', text: ' ' }
  const { parent, parentOffset } = editor.state.doc.resolve(position)
  const textOf = (from: number, to: number): string =>
    parent.isTextblock ? parent.textBetween(from, to, undefined, ' ') : ''
  insert(position, [
    ...(/\S$/.test(textOf(0, parentOffset)) ? [space] : []),
    ...paths.flatMap((path, index) => (index === 0 ? [pathNode(path)] : [space, pathNode(path)])),
    // Also at the end of the line, to write on after it.
    ...(/^\s/.test(textOf(parentOffset, parent.content.size)) ? [] : [space]),
  ])
}

/** notra-editor's `/` menu, while it is open. */
const SLASH_MENU = '[data-notra-slash-menu]'

/**
 * Markdown has no underline (which ⌘U / Ctrl+U would otherwise make), and
 * Mod+Enter submits composers rather than inserting a `<br>` hard break.
 */
const DisabledEditorShortcuts = Extension.create({
  name: 'disabledEditorShortcuts',
  priority: 200,
  addKeyboardShortcuts: () => ({
    'Mod-u': () => true,
    'Mod-Enter': () => true,
  }),
})

/** Whether the document holds no non-whitespace text or non-text Markdown blocks. */
function isEditorEmpty(editor: Editor): boolean {
  return editor.isEmpty || (editor.getText().trim() === '' && editor.getMarkdown().trim() === '')
}

/**
 * notra-editor's extensions, made with `options`, without the empty
 * paragraph Tiptap's StarterKit adds at the end of a document that ends
 * otherwise, as with a list, a picture or a video, as soon as anything
 * happens in it: a click in the text made a description a line taller,
 * empty below what it says. A press under such an end writes on a new line
 * all the same (see `focus`), and arrows and clicks after a picture or a
 * video at the end put the caret between blocks, where typing starts one.
 */
function descriptionExtensions(options: Parameters<typeof createNotraExtensions>[0]) {
  return createNotraExtensions(options).map((extension) =>
    extension.name === 'starterKit' ? extension.configure({ trailingNode: false }) : extension,
  )
}

/**
 * The editor of `DescriptionEditor`. Blocks still as they were loaded are
 * written back as the description had them, so that only what is edited
 * changes. Links open in the default browser when clicked, and from the
 * toolbar over them.
 */
export default function DescriptionNotra({
  markdown,
  onChange,
  onEmptyChange,
  onShown,
  placeholder: ownPlaceholder,
  ariaLabel,
  autoFocus = false,
  escapeBlurs = false,
  blockHandle = false,
  large = false,
  mediaPlaceId,
  className,
  testId,
  ref,
}: DescriptionEditorProps) {
  const t = useMessages()
  const placeholder = ownPlaceholder ?? t.issues.addDescription
  const onChangeRef = useRef(onChange)
  const onEmptyChangeRef = useRef(onEmptyChange)
  const escapeBlursRef = useRef(escapeBlurs)
  useEffect(() => {
    onChangeRef.current = onChange
    onEmptyChangeRef.current = onEmptyChange
    escapeBlursRef.current = escapeBlurs
  })
  /** The Markdown last handed on, or that the editor started with. */
  const baseline = useRef<string | null>(null)
  const lastEmpty = useRef<boolean | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const editorRef = useRef<Editor | null>(null)

  const flush = useCallback((): string | undefined => {
    clearTimeout(timer.current)
    timer.current = undefined
    const editor = editorRef.current
    if (editor === null || editor.isDestroyed || baseline.current === null) return undefined
    const typed = editor.getMarkdown()
    if (typed !== baseline.current) {
      baseline.current = typed
      onChangeRef.current(typed)
    }
    return typed
  }, [])

  const editor = useEditor(
    {
      extensions: [
        ...descriptionExtensions({
          dictionary: editorDictionary(),
          placeholder,
          ...(mediaPlaceId === undefined ? { features: FEATURES } : mediaOptions(mediaPlaceId)),
          markdown: { preserveSource: true },
          onLinkClick: (href) => {
            const target = browserLink(href)
            if (target !== null) api.openExternalLink(target)
            return true
          },
        }),
        DisabledEditorShortcuts,
        CaretAfterMedia,
        // After the editor's own keys, so that Esc closes its menus first.
        Extension.create({
          name: 'escapeBlurs',
          priority: 0,
          addKeyboardShortcuts: () => ({
            Escape: ({ editor: current }) => {
              if (!escapeBlursRef.current) return false
              current.view.dom.blur()
              return true
            },
          }),
        }),
      ],
      content: markdown,
      contentType: 'markdown',
      // Made once mounted, not while rendering: `useEditor` destroys an
      // editor made while rendering unless its effects run within a
      // millisecond, which a render not committed at once misses, and
      // notra-editor's handle, menus and panels mounted with it then read a
      // view and storage that are gone, which leaves the window blank.
      immediatelyRender: false,
      shouldRerenderOnTransaction: false,
      editorProps: {
        // The caret keeps off the edges, where the text fades out, as it scrolls.
        scrollThreshold: 40,
        scrollMargin: 40,
        attributes: {
          // The class notra-editor's styles format the document under.
          class: 'notra-content',
          'aria-label': ariaLabel ?? t.issues.description,
          'data-testid': testId,
          'data-user-text': '',
        },
        handleClick: (_view, _position, event) => openLink(event),
        handleDOMEvents: {
          // A middle click on a link opens nothing either.
          auxclick: (_view, event) => openLink(event),
        },
        handleKeyDown: (_view, event) => {
          // ⌘B makes text bold here, rather than hiding the sidebar.
          if (event.metaKey && event.key.toLowerCase() === 'b') event.stopPropagation()
          // Esc in the `/` menu closes the menu, and not the dialog the editor is in.
          if (event.key === 'Escape' && document.querySelector(SLASH_MENU) !== null) {
            event.stopPropagation()
          }
          return false
        },
      },
      onCreate: ({ editor: created }) => {
        baseline.current = created.getMarkdown()
        lastEmpty.current = isEditorEmpty(created)
      },
      onUpdate: ({ editor: updated }) => {
        const empty = isEditorEmpty(updated)
        if (empty !== lastEmpty.current) {
          lastEmpty.current = empty
          onEmptyChangeRef.current?.(empty)
        }
        clearTimeout(timer.current)
        timer.current = setTimeout(flush, SETTLE_MS)
      },
      onBlur: () => {
        flush()
      },
    },
    [],
  )

  useEffect(() => {
    editorRef.current = editor
    if (editor === null) return
    if (autoFocus) focusAt(editor, 'end')
    if (onShown !== undefined) return whenSized(editor.view.dom, onShown)
    // Once for each editor, as it is there.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])
  useEditorLanguage(editor, placeholder)

  // Before the editor goes, which happens after the layout effects are cleaned up.
  useLayoutEffect(
    () => () => {
      flush()
    },
    [flush],
  )

  useEffect(() => {
    const flushEdits = () => {
      flush()
    }
    window.addEventListener('pagehide', flushEdits)
    const unregister = onFlushIssueEdits(flushEdits)
    return () => {
      window.removeEventListener('pagehide', flushEdits)
      unregister()
    }
  }, [flush])

  useImperativeHandle(ref, () => ({
    focus: (at = 'start') => {
      if (editor) focusAt(editor, at)
    },
    flush,
    addFiles: (files, at) => {
      if (!editor || editor.isDestroyed) return false
      const handling = fileHandling(editor)
      const shows = (file: File): boolean =>
        handling?.onDrop !== undefined && handling.allowedMimeTypes?.includes(file.type) !== false
      const shown = files.filter(shows)
      const paths = files
        .filter((file) => !shows(file))
        .map((file) => api.pathForFile(file))
        .filter((path) => path !== '')
      if (shown.length === 0 && paths.length === 0) return false
      const { state, view } = editor
      const over = typeof at === 'object' ? view.posAtCoords({ left: at.x, top: at.y }) : null
      const position =
        at === 'caret'
          ? state.selection.from
          : over === null
            ? null
            : // Under the last line counts as in it, where that is blank.
              Math.min(over.pos, endOf(state))
      if (paths.length > 0) insertPaths(editor, paths, position)
      if (shown.length > 0) {
        // After the paths, where there are any.
        const added = editor.state.doc.content.size - state.doc.content.size
        handling!.onDrop!(editor, shown, position === null ? endOf(editor.state) : position + added)
      }
      view.focus()
      return true
    },
  }))

  return (
    <NotraEditorView
      // Mounted with each editor, so that its block handles and menus show at
      // once: a view mounted before its editor was made (see
      // `immediatelyRender`) takes it for one that cannot be edited until the
      // editor's first transaction, such as a click in the description.
      key={editor?.instanceId}
      editor={editor}
      blockHandle={blockHandle}
      tooltipDelay={0}
      className={cn('issue-description min-w-0', large && 'issue-description-large', className)}
    />
  )
}
