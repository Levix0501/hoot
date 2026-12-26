import { SearchIcon } from 'lucide-react'
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react'
import { entryName, type FoundFile, type PanelFolder } from '../../shared/files'
import { api } from '../lib/api'
import { fileIndex, listedFiles, readTyped } from '../lib/file-search'
import { useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { lookAtFolder, useFolderListing } from '../store/folder-listing'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'

/**
 * A field over the files of a folder (see `listedFiles`), the first of which
 * is chosen: a few letters of a file's path find it, and so does its whole
 * path as it was copied, typed or pasted, also that of one elsewhere on this
 * computer. The arrow keys and the pointer choose another, while the keyboard
 * focus stays in the field, and Enter or a click picks it.
 */
function FileFinder({ folder, onPick }: { folder: PanelFolder; onPick: (path: string) => void }) {
  const t = useMessages()
  const [text, setText] = useState('')
  /**
   * The file the text leads to as a path (see `HootApi.findFile`), `null` for
   * none, and while that is looked for, what the text before it led to;
   * `undefined` before anything was looked for.
   */
  const [file, setFile] = useState<FoundFile | null>()
  const [isAsking, setAsking] = useState(false)
  /** The file the arrow keys or the pointer chose, by its path. */
  const [chosen, setChosen] = useState<string | null>(null)
  /** Whether Enter was pressed while what the text leads to was looked for. */
  const entered = useRef(false)
  /** Counts the texts typed, of which only the last is still looked for. */
  const texts = useRef(0)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const listing = useFolderListing(folder)

  useEffect(() => lookAtFolder(folder), [folder])

  const typed = useMemo(() => readTyped(text), [text])
  const files = useMemo(() => fileIndex(listing?.files ?? []), [listing])
  const listed = useMemo(
    () => listedFiles(typed, listing?.changed ?? [], files, file ?? null),
    [typed, listing, files, file],
  )
  const isLooking = isAsking || listing === null
  const active = listed.find(({ path }) => path === chosen) ?? listed[0]

  useEffect(() => {
    if (!entered.current || isLooking) return
    entered.current = false
    if (active !== undefined) onPick(active.path)
  }, [isLooking, active, onPick])

  const type = (value: string) => {
    setText(value)
    setChosen(null)
    entered.current = false
    list.current?.scrollTo({ top: 0 })
    texts.current += 1
    const looks = value.trim() !== ''
    setAsking(looks)
    if (!looks) {
      setFile(undefined)
      return
    }
    const at = texts.current
    void api
      .findFile(folder, value.slice(0, 4_096))
      .catch(() => null)
      .then((answer) => {
        if (at !== texts.current) return
        setFile(answer)
        setAsking(false)
      })
  }
  const onPaste = (event: ClipboardEvent) => {
    // A file copied in Finder or File Explorer, by its path.
    const [copied] = event.clipboardData.files
    const path = copied === undefined ? '' : api.pathForFile(copied)
    if (path === '') return
    event.preventDefault()
    type(path)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      // Which comes first is not known yet.
      if (isLooking && chosen === null) entered.current = true
      else if (active !== undefined) onPick(active.path)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (active === undefined) return
    const next = listed.indexOf(active) + (event.key === 'ArrowDown' ? 1 : -1)
    const to = (next + listed.length) % listed.length
    setChosen(listed[to]!.path)
    list.current?.children[to]?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <>
      <label className="flex h-12 items-center gap-2.5 border-b px-4">
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          value={text}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-label={t.newTab.fileNameOrPath}
          aria-expanded
          aria-controls={id}
          aria-activedescendant={active && `${id}-${listed.indexOf(active)}`}
          placeholder={t.newTab.fileNameOrPath}
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          onChange={(event) => type(event.target.value)}
          onPaste={onPaste}
          onKeyDown={onKeyDown}
          data-testid="open-file-field"
        />
      </label>
      <div
        ref={list}
        id={id}
        role="listbox"
        aria-label={t.newTab.openFile}
        className="h-84 scroll-py-2 overflow-y-auto p-2"
      >
        {listed.map(({ path, folder: shownFolder }, index) => (
          <div
            key={path}
            id={`${id}-${index}`}
            role="option"
            aria-selected={path === active?.path}
            className="flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-sm select-none aria-selected:bg-accent aria-selected:text-accent-foreground"
            // The keyboard focus stays in the field.
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={() => setChosen(path)}
            onClick={() => onPick(path)}
            data-user-text=""
            data-testid="open-file-option"
            data-path={path}
          >
            <span className="max-w-full shrink-0 truncate">{entryName(path)}</span>
            {/* The folder is cut off at its start, which says less than its end. */}
            <span className="min-w-0 truncate text-[13px] text-muted-foreground [direction:rtl]">
              <bdi>{shownFolder}</bdi>
            </span>
          </div>
        ))}
        {listed.length === 0 && listing !== null && file !== undefined && (
          <div className="flex h-8 items-center justify-center text-sm text-muted-foreground">
            {typed?.isPath ? t.newTab.noSuchFile : t.newTab.noMatches}
          </div>
        )}
      </div>
    </>
  )
}

/** Opens a file of a folder, in the place of the new tab it was opened from if it was (see `AppState.openingFile`). */
export function OpenFileDialog() {
  const t = useMessages()
  const opening = useAppStore((state) => state.openingFile)
  const finish = useAppStore((state) => state.finishOpeningFile)
  // Kept while the dialog fades out after it closes.
  const [shown, setShown] = useState(opening)
  if (opening !== null && opening !== shown) setShown(opening)

  return (
    <Dialog
      open={opening !== null}
      onOpenChange={(open) => {
        if (!open) finish(null)
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={focusAfterOverlay}
        className="gap-0 overflow-hidden p-0 sm:max-w-xl"
        data-testid="open-file-dialog"
      >
        <DialogTitle className="sr-only">{t.newTab.openFile}</DialogTitle>
        {shown !== null && <FileFinder folder={shown.folder} onPick={finish} />}
      </DialogContent>
    </Dialog>
  )
}
