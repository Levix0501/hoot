import 'notra-editor/styles.css'
import '../files/markdown-editor.css'
import './description-editor.css'
import { Extension } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
import { useEditor, type Editor } from '@tiptap/react'
import {
  NotraEditorView,
  createDictionary,
  createNotraExtensions,
  markdownFeatures,
} from 'notra-editor'
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react'
import { issueMediaNameOf, issueMediaUrl } from '../../../shared/issue-media'
import { browserLink } from '../../../shared/links'
import { api } from '../../lib/api'
import { toast } from '../../lib/toast'
import { cn } from '../../lib/utils'
import { onFlushIssueEdits } from '../../store/app-store'
import type { DescriptionEditorProps } from './description-editor'
import { openLink } from './markdown'

/** How long typing pauses before what was typed is handed on. */
const SETTLE_MS = 300

/**
 * What a description holds: what GitHub Flavored Markdown keeps, without
 * underlines, which it cannot keep, and with pictures and videos where a
 * computer keeps them (see `mediaPlaceId`).
 */
const FEATURES = { ...markdownFeatures, underline: false, image: false }
const FEATURES_WITH_MEDIA = { ...markdownFeatures, underline: false, video: true }

/** The schemes of the addresses of pictures and videos shown as they are: on the web, or in the address itself. */
const SHOWN_SCHEMES: ReadonlySet<string> = new Set(['http:', 'https:', 'data:', 'blob:'])

/**
 * The address a picture or a video of a description shows from: one a
 * computer keeps, from the computer of `placeId` (see `issueMediaUrl`), and
 * one on the web as it is. Nothing else shows.
 */
function mediaUrl(placeId: number | null, src: string): string {
  const name = issueMediaNameOf(src)
  if (name !== null) return issueMediaUrl(placeId, name)
  const scheme = /^[A-Za-z][A-Za-z\d+.-]*:/.exec(src)?.[0].toLowerCase()
  if (scheme !== undefined && SHOWN_SCHEMES.has(scheme)) return src
  if (src.startsWith('//')) return `https:${src}`
  throw new Error(`"${src}" is not shown.`)
}

/** What notra-editor is made with for a description whose pictures and videos the computer of `placeId` keeps. */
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
 * Keeps a picture or a video pasted, dropped or picked into a description
 * on the computer of `placeId` (see `addIssueMedia`), and gives what the
 * description refers to it with; or says why it is not kept.
 */
async function addMedia(placeId: number | null, file: File): Promise<string> {
  const source = api.pathForFile(file)
  // Only what is in no file is read here: a picture pasted from the clipboard.
  const bytes = source === '' ? new Uint8Array(await file.arrayBuffer()) : null
  const result = await api.addIssueMedia(placeId, file.type, bytes, source)
  if (result.kind === 'added') return result.reference
  const what = file.type.startsWith('video/') ? 'video' : 'picture'
  toast.error(`Could not add the ${what}.`, { description: result.message })
  throw new Error(result.message)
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

/**
 * Whether the editor is up: notra-editor's block handle reads its view as
 * it mounts and throws once there is none, which leaves the window blank,
 * and `useEditor` can destroy the editor it has just made before the handle
 * mounts. An editor says it is created a moment after it is made.
 */
function useViewMounted(editor: Editor | null): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (editor === null) return () => {}
      // `create` comes just before `isInitialized` is set.
      const created = () => queueMicrotask(onChange)
      editor.on('create', created)
      editor.on('unmount', onChange)
      editor.on('destroy', onChange)
      return () => {
        editor.off('create', created)
        editor.off('unmount', onChange)
        editor.off('destroy', onChange)
      }
    },
    [editor],
  )
  return useSyncExternalStore(
    subscribe,
    () => editor !== null && editor.isInitialized && !editor.isDestroyed,
  )
}

/** Whether the document holds no non-whitespace text or non-text Markdown blocks. */
function isEditorEmpty(editor: Editor): boolean {
  return editor.isEmpty || (editor.getText().trim() === '' && editor.getMarkdown().trim() === '')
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
  placeholder = 'Add description…',
  ariaLabel = 'Description',
  escapeBlurs = false,
  blockHandle = false,
  mediaPlaceId,
  className,
  testId,
  ref,
}: DescriptionEditorProps) {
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
        ...createNotraExtensions({
          dictionary: createDictionary(),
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
      shouldRerenderOnTransaction: false,
      editorProps: {
        attributes: {
          // The class notra-editor's styles format the document under.
          class: 'notra-content',
          'aria-label': ariaLabel,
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
  }, [editor])

  const viewMounted = useViewMounted(editor)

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
      if (!editor) return
      // Not with the focus command, which waits for the next frame: keys typed meanwhile would go astray.
      const { state, view } = editor
      const selection = at === 'end' ? Selection.atEnd(state.doc) : Selection.atStart(state.doc)
      view.dispatch(state.tr.setSelection(selection).scrollIntoView())
      view.focus()
    },
    flush,
  }))

  return (
    <NotraEditorView
      editor={editor}
      blockHandle={blockHandle && viewMounted}
      className={cn('issue-description min-w-0', className)}
    />
  )
}
