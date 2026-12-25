import { FileTextIcon, GlobeIcon } from 'lucide-react'
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { shownAddress } from '../../shared/browser'
import { entryName, folderKey, type FoundFile, type PanelFolder } from '../../shared/files'
import { messages } from '../../shared/i18n/messages'
import { isRemotePath } from '../../shared/remote'
import { getTool } from '../../shared/tools'
import { setUpAgent, useProjectAgentChoices } from '../lib/agent-choices'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import {
  canPick,
  fileIndex,
  itemAfter,
  itemKey,
  pagesAndFiles,
  readTyped,
  typedItems,
  type NewTabItem,
} from '../lib/new-tab'
import { cn } from '../lib/utils'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { lookAtFolder, useNewTabStore } from '../store/new-tab-store'
import { tabStrip } from '../store/session-order'
import { AgentChoiceLabel } from './chat-agent-menu'
import { ToolIcon } from './tool-icon'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'

/** Opens what was picked in a pane's panel in that pane, last among its tabs. */
function openItem(item: NewTabItem, folder: PanelFolder, paneId: string): void {
  const app = useAppStore.getState()
  const strip = tabStrip(folder)
  const { projectRoot, worktreePath } = folder
  const options = { focus: true, paneId }
  switch (item.kind) {
    case 'agent':
      app.startInPane(strip, paneId, () =>
        app.newWorktreeSession(projectRoot, worktreePath, item.agent.id),
      )
      break
    case 'terminal':
      app.startInPane(strip, paneId, () => app.newTerminalSession(projectRoot, worktreePath))
      break
    case 'browser':
      app.openBrowser(folder, null, options)
      break
    case 'page':
      app.openBrowser(folder, item.url, options)
      break
    case 'file':
      app.openFile(folder, item.path, options)
      break
    case 'set-up':
      setUpAgent(messages().common.couldNotStartSession)
      break
  }
}

/** A name, and in the room it leaves, `children` in muted text. */
function NameLabel({
  name,
  className,
  children,
}: {
  name: string
  className?: string
  children: ReactNode
}) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
      <span className="max-w-full shrink-0 truncate">{name}</span>
      <span className={cn('min-w-0 truncate text-[13px] text-muted-foreground', className)}>
        {children}
      </span>
    </span>
  )
}

/** What an item shows: its icon and its name, and in muted text what tells it from others of that name. */
function ItemLabel({ item }: { item: NewTabItem }) {
  const t = useMessages()
  switch (item.kind) {
    case 'agent':
      return <AgentChoiceLabel agent={item.agent} />
    case 'terminal':
      return (
        <>
          <ToolIcon toolId="shell" className="size-4" />
          {getTool('shell').label}
        </>
      )
    case 'browser':
      return (
        <>
          <GlobeIcon className="size-4" />
          {t.newTab.browser}
        </>
      )
    case 'page':
      return (
        <>
          <GlobeIcon className="size-4" />
          <NameLabel name={shownAddress(item.url)}>{item.by}</NameLabel>
        </>
      )
    case 'file':
      return (
        <>
          <FileTextIcon className="size-4" />
          {/* The folder is cut off at its start, which says less than its end. */}
          <NameLabel name={entryName(item.path)} className="[direction:rtl]">
            <bdi>{item.folder}</bdi>
          </NameLabel>
        </>
      )
    case 'set-up':
      return t.common.setUpAgent
    case 'checking':
      return t.common.checking
    case 'no-agents':
      return t.common.noAgents
  }
}

/** The test ids of the items, where one names more than its kind. */
function testIdOf(item: NewTabItem): string {
  return `session-tabs-${item.kind === 'agent' ? `agent-${item.agent.id}` : item.kind}`
}

/**
 * What the `+` of a folder's pane opens: a field over two columns, the
 * sessions that can start on the left, and on the right Browser, the pages
 * the folder's sessions serve now and the files changed last in it. What is
 * typed or pasted in the field, a web address, a file's path or a few
 * letters of a name, is looked for in all of them and in the folder's files,
 * and the columns give way to one list, whose first is chosen. The arrow
 * keys and the pointer choose another, while the keyboard focus stays in the
 * field.
 */
function NewTabPanel({ folder, pick }: { folder: PanelFolder; pick: (item: NewTabItem) => void }) {
  const t = useMessages()
  const [text, setText] = useState('')
  /**
   * The file the text leads to as a path (see `HootApi.findFile`): while that
   * is looked for, the one the text before it led to, and `undefined` until
   * the first is known.
   */
  const [file, setFile] = useState<FoundFile | null>()
  const [isAsking, setAsking] = useState(false)
  /** The item the arrow keys or the pointer chose, by its key. */
  const [chosen, setChosen] = useState<string | null>(null)
  /** Whether Enter was pressed while what the text leads to was looked for. */
  const entered = useRef(false)
  /** Counts the texts typed, of which only the last is still looked for. */
  const texts = useRef(0)
  const field = useRef<HTMLInputElement>(null)
  const id = useId()
  const around = useNewTabStore((state) => (state.key === folderKey(folder) ? state : null))
  const listing = around?.listing ?? null
  const agents = useProjectAgentChoices(folder.projectRoot)

  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), [])
  useEffect(
    () => lookAtFolder({ projectRoot: folder.projectRoot, worktreePath: folder.worktreePath }),
    [folder.projectRoot, folder.worktreePath],
  )

  const sessions: NewTabItem[] =
    agents === null
      ? [{ kind: 'checking' }]
      : agents.length > 0
        ? agents.map((agent) => ({ kind: 'agent', agent }))
        : [{ kind: isRemotePath(folder.projectRoot) ? 'no-agents' : 'set-up' }]
  sessions.push({ kind: 'terminal' })
  const places = pagesAndFiles(around?.pages ?? [], listing?.changed ?? [], sessions.length)

  const typed = useMemo(() => readTyped(text), [text])
  const files = useMemo(() => fileIndex(listing?.files ?? []), [listing])
  const found =
    typed === null
      ? null
      : typedItems(typed, [...sessions, ...places], files, listing === null ? undefined : file)
  const isLooking = isAsking || (typed !== null && !typed.isAddress && listing === null)
  const columns = found === null ? [sessions, places] : [found]
  const active =
    columns.flat().find((item) => itemKey(item) === chosen) ?? (found === null ? null : found[0])

  useEffect(() => {
    if (!entered.current || isLooking) return
    entered.current = false
    if (active) pick(active)
  }, [isLooking, active, pick])

  const idOf = (item: NewTabItem) => {
    const column = columns.findIndex((items) => items.includes(item))
    return `${id}-${column}-${columns[column]!.indexOf(item)}`
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      // Which comes first is not known yet.
      if (isLooking && chosen === null) entered.current = true
      else if (active) pick(active)
      return
    }
    const next = itemAfter(event.key, active ?? null, columns)
    if (next === null) return
    event.preventDefault()
    setChosen(itemKey(next))
    document.getElementById(idOf(next))?.scrollIntoView({ block: 'nearest' })
  }
  const type = (value: string) => {
    setText(value)
    setChosen(null)
    entered.current = false
    texts.current += 1
    const read = readTyped(value)
    const looks = read !== null && !read.isAddress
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

  return (
    <div className="flex min-h-0 w-[36rem] max-w-(--available-width) flex-col gap-1 p-1">
      <div className="flex h-8 shrink-0 items-center rounded-lg border border-input/30 bg-input/30 px-2">
        <input
          ref={field}
          value={text}
          spellCheck={false}
          autoComplete="off"
          role="combobox"
          aria-label={t.newTab.addressOrPath}
          aria-expanded
          aria-controls={id}
          aria-activedescendant={active ? idOf(active) : undefined}
          placeholder={t.newTab.addressOrPath}
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
          onChange={(event) => type(event.target.value)}
          onPaste={(event) => {
            // A file copied in Finder or File Explorer, by its path.
            const [copied] = event.clipboardData.files
            const path = copied === undefined ? '' : api.pathForFile(copied)
            if (path === '') return
            event.preventDefault()
            type(path)
          }}
          onKeyDown={onKeyDown}
          data-testid="session-tabs-field"
        />
      </div>
      <div
        id={id}
        role="listbox"
        aria-label={t.newTab.title}
        className="flex min-h-0 gap-1 overflow-y-auto"
      >
        {columns.map((items, column) => (
          <div
            key={column}
            role="group"
            className={cn(
              'flex h-fit flex-col',
              found === null && column === 0 ? 'w-[18.25rem] shrink-0' : 'min-w-0 flex-1',
            )}
          >
            {items.map((item) => (
              <div
                key={itemKey(item)}
                id={idOf(item)}
                role="option"
                aria-selected={item === active}
                aria-disabled={!canPick(item)}
                className="flex h-7 shrink-0 cursor-default items-center gap-1.5 rounded-md px-1.5 select-none aria-disabled:opacity-50 aria-selected:bg-accent aria-selected:text-accent-foreground [&_svg]:shrink-0"
                // The keyboard focus stays in the field.
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={() => canPick(item) && setChosen(itemKey(item))}
                onPointerLeave={() => setChosen(null)}
                onClick={() => canPick(item) && pick(item)}
                data-testid={testIdOf(item)}
              >
                <ItemLabel item={item} />
              </div>
            ))}
            {items.length === 0 && (
              <div className="flex h-7 items-center justify-center text-muted-foreground">
                {!isLooking && (typed?.isPath ? t.newTab.noSuchFile : t.newTab.noMatches)}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * The `+` after the tabs of a folder's pane, drawn as `render` with
 * `children` in it, and the panel it opens (see `NewTabPanel`): what is
 * picked there opens in the pane. `open` and `onOpenChange` open and close
 * the panel.
 */
export function NewTabPicker({
  folder,
  paneId,
  render,
  children,
  open,
  onOpenChange,
}: {
  folder: PanelFolder
  paneId: string
  render: ReactElement
  children: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const t = useMessages()
  return (
    // Modal, so that a press on a web page beside it closes it too.
    <Popover modal open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={render} onPointerEnter={() => lookAtFolder(folder)}>
        {children}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        // As wide as a pane, it would else open over the one before its own.
        collisionAvoidance={{ align: 'shift' }}
        className="max-h-(--available-height) w-auto gap-0 p-0 [app-region:no-drag]"
        initialFocus={false}
        finalFocus={focusAfterOverlay}
        aria-label={t.newTab.title}
        data-testid="session-tabs-new-tab"
      >
        <NewTabPanel
          folder={folder}
          pick={(item) => {
            openItem(item, folder, paneId)
            onOpenChange(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
