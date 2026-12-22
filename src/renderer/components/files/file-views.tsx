import { Editor, type EditorFactory } from '@pierre/diffs/edit'
import { EditProvider } from '@pierre/diffs/react'
import { CodeXmlIcon, EyeIcon, FolderOpenIcon, ImageIcon } from 'lucide-react'
import { lazy, memo, Suspense, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { entryName, folderKey, type PanelFolder } from '../../../shared/files'
import { isRemotePath } from '../../../shared/remote'
import { api } from '../../lib/api'
import { cn } from '../../lib/utils'
import {
  editStateKey,
  focusNextEditor,
  formattedView,
  isUnsaved,
  useFilesStore,
  type FileTab,
  type FileView,
  type OpenText,
} from '../../store/files-store'
import { Button } from '../ui/button'
import { TooltipProvider } from '../ui/tooltip'
import { BUTTON_CLASS, NavigationButton } from '../navigation-button'
import { ConflictDiff, TextFileEditor } from './code-views'
import { Notice } from './notice'

/** A Markdown file's preview, whose editor loads with the first one shown. */
const MarkdownEditor = lazy(() => import('./markdown-editor'))

/** Makes the editors of open files. */
const createEditor: EditorFactory<undefined, undefined> = (type, options, key) =>
  new Editor(type, options, key)

/** What the editors of open files need around them. */
export function FileEditProvider({ children }: { children: ReactNode }) {
  return <EditProvider createEditor={createEditor}>{children}</EditProvider>
}

/** A size in bytes as people read it: `12.3 MB`. */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`
  const units = ['KB', 'MB', 'GB']
  let size = bytes / 1024
  let unit = 0
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024
    unit++
  }
  return `${size.toFixed(1)} ${units[unit]}`
}

/**
 * What an open file shows when it cannot be edited: why, and a way to it in
 * Finder, unless it is on another computer.
 */
function Unavailable({
  folder,
  path,
  message,
}: {
  folder: PanelFolder
  path: string
  message: string
}) {
  return (
    <div
      className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-[13px] text-muted-foreground"
      data-testid="file-unavailable"
    >
      <p className="max-w-80">{message}</p>
      {!isRemotePath(folder.projectRoot) && (
        <Button variant="outline" size="sm" onClick={() => api.revealFile(folder, path)}>
          <FolderOpenIcon />
          Reveal in {api.fileManager}
        </Button>
      )}
    </div>
  )
}

/** Only the editor's key matters: it shows its first text, then keeps its own. */
const MemoTextFileEditor = memo(
  TextFileEditor,
  (before, after) =>
    before.folderId === after.folderId &&
    before.path === after.path &&
    before.generation === after.generation,
)

/**
 * An open text file: its editor, or for an SVG file its image and for a
 * Markdown file its preview if the tab shows that, with a notice above it
 * while the file is gone or could not be saved. When the file changed on
 * disk while edits were unsaved, the difference shows in their place, and
 * the user picks which to keep.
 */
function TextTab({
  folder,
  path,
  text,
  view,
}: {
  folder: PanelFolder
  path: string
  text: OpenText
  view: FileView | null
}) {
  const folderId = folderKey(folder)
  const resolveConflict = useFilesStore((state) => state.resolveConflict)
  const saveNow = useFilesStore((state) => state.saveNow)
  if (text.conflict !== null) {
    return (
      <>
        <Notice>
          <span className="min-w-0 flex-1" data-testid="file-conflict">
            This file changed on disk while you had unsaved changes. Lines marked − are only in the
            file on disk, lines marked + only in your changes.
          </span>
          <span className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => resolveConflict(folderId, path, 'disk')}
              data-testid="file-conflict-use-disk"
            >
              Use the File on Disk
            </Button>
            <Button
              size="sm"
              onClick={() => resolveConflict(folderId, path, 'mine')}
              data-testid="file-conflict-keep-mine"
            >
              Keep My Changes
            </Button>
          </span>
        </Notice>
        <ConflictDiff path={path} disk={text.conflict.disk} local={text.local} />
      </>
    )
  }
  return (
    <>
      {text.deleted ? (
        <Notice>
          <span className="min-w-0 flex-1" data-testid="file-deleted">
            This file is no longer on disk.
            {isUnsaved(text) && ' Your unsaved changes stay here until you close this tab.'}
          </span>
        </Notice>
      ) : text.saveError !== null ? (
        <Notice tone="error">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]" data-testid="file-save-error">
            Could not save this file: {text.saveError}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="text-foreground"
            onClick={() => saveNow(folderId, path)}
          >
            Try Again
          </Button>
        </Notice>
      ) : null}
      {view === 'image' ? (
        <SvgImage folder={folder} path={path} text={text.local} />
      ) : view === 'preview' ? (
        <Suspense fallback={<div className="flex-1" />}>
          <MarkdownEditor
            key={editStateKey(folderId, path, text.generation)}
            folder={folder}
            path={path}
            top={text.top}
            generation={text.generation}
            initialText={text.local}
          />
        </Suspense>
      ) : (
        <MemoTextFileEditor
          key={editStateKey(folderId, path, text.generation)}
          folderId={folderId}
          path={path}
          generation={text.generation}
          initialText={text.local}
        />
      )}
    </>
  )
}

/**
 * An image, whole and in the middle. A picture shows at its own size, or
 * smaller to fit the panel. An SVG image, which scales, fills the panel, on
 * white, as it may well draw in black on nothing. When the file holds no
 * image that can be drawn, as when it is broken, the tab says so instead.
 */
function ImageView({
  folder,
  path,
  src,
  svg = false,
}: {
  folder: PanelFolder
  path: string
  src: string
  svg?: boolean
}) {
  // The image that could not be drawn; the file's next one may be.
  const [broken, setBroken] = useState<string | null>(null)
  if (broken === src) {
    return <Unavailable folder={folder} path={path} message="This image cannot be shown here." />
  }
  return (
    <div
      className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-3"
      data-testid="file-image"
    >
      <img
        src={src}
        alt={entryName(path)}
        draggable={false}
        className={cn(
          'max-h-full max-w-full rounded-sm object-contain shadow-sm',
          svg && 'size-full bg-white p-3',
        )}
        onError={() => setBroken(src)}
      />
    </div>
  )
}

/**
 * The image an SVG file's text draws: the text in its editor, unsaved edits
 * and all. As an image, the SVG runs no scripts and loads nothing else.
 */
function SvgImage({ folder, path, text }: { folder: PanelFolder; path: string; text: string }) {
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`, [text])
  return <ImageView folder={folder} path={path} src={src} svg />
}

/** What a file's tab shows: its file, or why the file cannot be shown. */
export function FileBody({ folder, tab }: { folder: PanelFolder; tab: FileTab }) {
  switch (tab.content.kind) {
    case 'loading':
      return <div className="flex-1" />
    case 'text':
      return <TextTab folder={folder} path={tab.path} text={tab.content.text} view={tab.view} />
    case 'image':
      return <ImageView folder={folder} path={tab.path} src={tab.content.url} />
    case 'not-text':
      return (
        <Unavailable
          folder={folder}
          path={tab.path}
          message="This file is not UTF-8 text, so it cannot be shown here."
        />
      )
    case 'too-large':
      return (
        <Unavailable
          folder={folder}
          path={tab.path}
          message={`This file is too large to open here (${formatSize(tab.content.size)}).`}
        />
      )
    case 'missing':
      return <Unavailable folder={folder} path={tab.path} message="This file is no longer there." />
    case 'error':
      return (
        <Unavailable
          folder={folder}
          path={tab.path}
          message={`This file could not be read: ${tab.content.message}`}
        />
      )
  }
}

/** What the button right of the tabs offers, by the view it switches to. */
const VIEW_OFFERS: Record<FileView, { label: string; ariaLabel: string; icon: ReactElement }> = {
  text: { label: 'Show source', ariaLabel: 'Show Source', icon: <CodeXmlIcon /> },
  image: { label: 'Show image', ariaLabel: 'Show Image', icon: <ImageIcon /> },
  preview: { label: 'Show preview', ariaLabel: 'Show Preview', icon: <EyeIcon /> },
}

/**
 * The view a file's tab can switch to with the button right of its pane's
 * tabs, and the one it shows: none unless it is an SVG or Markdown file
 * whose text is not at odds with the file on disk.
 */
export function viewToggle(tab: FileTab): { view: FileView; formatted: FileView } | null {
  const view = tab.content.kind === 'text' && tab.content.text.conflict === null ? tab.view : null
  const formatted = formattedView(tab.path)
  return view === null || formatted === null ? null : { view, formatted }
}

/**
 * The button right of a pane's tabs that shows the text of an SVG or
 * Markdown file in place of its image or preview (`formatted`), giving its
 * editor the keyboard focus, or its image or preview in place of its text (a
 * preview takes the focus too). Its tooltip shows as the navigation's do.
 */
export function FileViewToggle({
  folderId: key,
  path,
  view,
  formatted,
}: {
  folderId: string
  path: string
  view: FileView
  formatted: FileView
}) {
  const setTabView = useFilesStore((state) => state.setTabView)
  const next = view === 'text' ? formatted : 'text'
  const offer = VIEW_OFFERS[next]
  return (
    <div className="ms-auto flex shrink-0 items-center ps-2 [app-region:no-drag]">
      <TooltipProvider delay={700} timeout={300}>
        <NavigationButton label={offer.label}>
          <Button
            variant="ghost"
            size="icon-sm"
            className={BUTTON_CLASS}
            onClick={() => {
              if (next !== 'image') focusNextEditor(key, path)
              setTabView(key, path, next)
            }}
            aria-label={offer.ariaLabel}
            data-testid="file-view-toggle"
            data-view={view}
          >
            {offer.icon}
          </Button>
        </NavigationButton>
      </TooltipProvider>
    </div>
  )
}
