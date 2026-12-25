import 'notra-editor/styles.css'
import '../files/markdown-editor.css'
import './description-editor.css'
import { Extension } from '@tiptap/core'
import { Selection } from '@tiptap/pm/state'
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
  placeholder: ownPlaceholder,
  ariaLabel,
  escapeBlurs = false,
  blockHandle = false,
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
      if (!editor) return
      // Not with the focus command, which waits for the next frame: keys typed meanwhile would go astray.
      const { state, view } = editor
      const { doc, schema, tr } = state
      if (at === 'end' && doc.lastChild?.type !== schema.nodes.paragraph) {
        // At the end of what does not end in a paragraph, such as a list, a
        // picture or a video, on a line of its own after it, which is no edit
        // to undo and, left empty, none of the Markdown.
        tr.insert(doc.content.size, schema.nodes.paragraph!.create()).setMeta('addToHistory', false)
      }
      const selection = at === 'end' ? Selection.atEnd(tr.doc) : Selection.atStart(tr.doc)
      view.dispatch(tr.setSelection(selection).scrollIntoView())
      view.focus()
    },
    flush,
    addFiles: (files, point) => {
      if (!editor || editor.isDestroyed) return false
      const handling = fileHandling(editor)
      const allowed = handling?.allowedMimeTypes
      const taken = files.filter((file) => allowed === undefined || allowed.includes(file.type))
      if (handling?.onDrop === undefined || taken.length === 0) return false
      const { state, view } = editor
      const dropped = point && view.posAtCoords({ left: point.x, top: point.y })
      handling.onDrop(editor, taken, dropped ? dropped.pos : state.doc.content.size)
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
      className={cn('issue-description min-w-0', className)}
    />
  )
}
