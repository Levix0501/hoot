import { BotIcon, FilePlusIcon, GlobeIcon, SearchIcon } from 'lucide-react'
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import type { PanelFolder } from '../../shared/files'
import { isRemotePath, parseRemotePath } from '../../shared/remote'
import { digitOf } from '../../shared/session-shortcuts'
import { getTool } from '../../shared/tools'
import { useProjectAgentChoices, type AgentChoice } from '../lib/agent-choices'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { focusNewTab, isFolderMissing, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { lookAtFolder } from '../store/folder-listing'
import { tabStrip } from '../store/session-order'
import { computerConnectionText } from './computer-group'
import { MarkedAgentIcon } from './provider-icon'
import { ToolIcon } from './tool-icon'
import { Kbd } from './ui/kbd'
import { useComputers } from './use-sidebar-project'

const PILL = 'h-9 w-full min-w-0 rounded-full border'

/** What a new tab can become: an agent's session, a Terminal session, a web page or a file. */
interface Offer {
  /** Its test id's end. */
  id: string
  label: ReactNode
  /** Opens it in the tab's place; `null` for an agent still being checked for. */
  open: (() => void) | null
  /** Called as the pointer comes to it. */
  prepare?: () => void
}

/** An offer's icon and name, and for an agent's, the effort level after the name. */
function OfferLabel({
  icon,
  name,
  effort = null,
  mono = false,
}: {
  icon: ReactNode
  name: string
  effort?: string | null
  mono?: boolean
}) {
  return (
    <>
      {icon}
      {/* In a narrow pane the name is cut off first, then the level, and the digit stays. */}
      <span className="flex min-w-0 items-center gap-2.5 overflow-hidden">
        <span className={cn('min-w-0 truncate', mono && 'font-mono text-[13px]')}>{name}</span>
        {effort !== null && (
          <span className="shrink-0 font-mono text-[13px] text-muted-foreground">{effort}</span>
        )}
      </span>
    </>
  )
}

/** An agent's icon, and the model it runs, or while that is not known, its name. */
function AgentLabel({ agent: { harness, mark, model, name, effort } }: { agent: AgentChoice }) {
  return (
    <OfferLabel
      icon={<MarkedAgentIcon harness={harness} mark={mark} className="size-4" />}
      name={model ?? name}
      effort={effort}
      mono={model !== null}
    />
  )
}

/** A pill that opens an offer, with the digit that does too, for the first nine. */
function Pill({
  offer: { id, label, open, prepare },
  digit,
  apart,
  disabled,
}: {
  offer: Offer
  digit: number
  /** Whether it is set off from the one before it. */
  apart: boolean
  disabled: boolean
}) {
  if (open === null) return <div className={PILL} data-testid="new-tab-agent-place" />
  const key = digit <= 9 ? String(digit) : undefined
  return (
    <button
      type="button"
      className={cn(
        PILL,
        apart && 'mt-2.5',
        'flex cursor-default items-center gap-2.5 ps-3.5 pe-1.5 text-left text-sm transition-colors outline-none select-none hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
      )}
      disabled={disabled}
      onClick={open}
      onPointerEnter={prepare}
      aria-keyshortcuts={key}
      data-testid={`new-tab-${id}`}
    >
      {label}
      {key !== undefined && (
        <Kbd
          className="ms-auto h-6 min-w-6 shrink-0 rounded-full px-2 font-normal text-foreground/60 tabular-nums"
          aria-hidden
        >
          {key}
        </Kbd>
      )}
    </button>
  )
}

/** A path as it is on the computer it is of. */
function pathThere(path: string): string {
  return parseRemotePath(path)?.path ?? path
}

/** Why nothing can open in a folder now, in words: it is missing, or its computer is not connected. */
function useBlocker({ projectRoot, worktreePath }: PanelFolder): string | null {
  const t = useMessages()
  const missing = useAppStore((state) => isFolderMissing(state, { projectRoot, worktreePath }))
  const computerId = parseRemotePath(projectRoot)?.computerId
  const computer = useComputers().find(({ id }) => id === computerId)
  const connection = computer === undefined ? null : computerConnectionText(computer)
  if (connection !== null || !missing) return connection
  return worktreePath === null
    ? t.projects.folderMissing(pathThere(projectRoot))
    : t.worktrees.folderMissingAt(pathThere(worktreePath))
}

/** Gives a function that does what it is given, unless what it was given before is not done yet. */
function useOneAtATime(): (what: () => Promise<void>) => Promise<void> {
  const busy = useRef(false)
  return async (what) => {
    if (busy.current) return
    busy.current = true
    try {
      await what()
    } finally {
      busy.current = false
    }
  }
}

/**
 * The page of a new tab: a column of pills in the middle of it, one for each
 * agent, titled as in the menus, a Terminal session, a web page, a new
 * Markdown file and a file of the folder's. What is picked opens in the tab's
 * place, by a click or by the digit on its pill; the arrow keys go from one
 * pill to the next. While the agents are being found, as when Hoot has just
 * started, blank pills hold their places. When nothing can open in the
 * folder, a line under them says why.
 */
export function NewTabPage({
  folder,
  id,
  paneId,
  focused,
}: {
  folder: PanelFolder
  /** The tab's, by which the page is found to give it the keyboard focus. */
  id: string
  /** The pane that shows it. */
  paneId: string
  /** Whether that is the focused pane, whose page takes the keyboard focus. */
  focused: boolean
}) {
  const t = useMessages()
  const agents = useProjectAgentChoices(folder.projectRoot)
  const enabled = useAppStore(
    (state) => state.providers?.agents.filter((agent) => agent.enabled).length ?? 0,
  )
  const newWorktreeSession = useAppStore((state) => state.newWorktreeSession)
  const newTerminalSession = useAppStore((state) => state.newTerminalSession)
  const openBrowser = useAppStore((state) => state.openBrowser)
  const startInPane = useAppStore((state) => state.startInPane)
  const createMarkdown = useFilesStore((state) => state.createMarkdown)
  const openFile = useAppStore((state) => state.openFile)
  const startOpeningFile = useAppStore((state) => state.startOpeningFile)
  const showSettings = useAppStore((state) => state.showSettings)
  const focusPane = useAppStore((state) => state.focusPane)
  const blocker = useBlocker(folder)
  const { projectRoot, worktreePath } = folder
  const strip = tabStrip(folder)

  useLayoutEffect(() => {
    if (focused) focusNewTab(id)
  }, [focused, id])

  // A session or a new file is made before it takes the page's place: a
  // second click meanwhile makes no other.
  const make = useOneAtATime()
  const startSession = (agentId: string) =>
    startInPane(strip, paneId, () => newWorktreeSession(projectRoot, worktreePath, agentId))
  const newMarkdown = async () => {
    const path = await createMarkdown(folder)
    if (path !== null) openFile(folder, path, { focus: true, paneId })
  }

  const isRemote = isRemotePath(projectRoot)
  const places = agents === null && !isRemote ? Math.max(1, enabled) : 0
  const sessions: Offer[] = [
    ...Array.from({ length: places }, (_, place) => ({
      id: `place-${place}`,
      label: null,
      open: null,
    })),
    ...(agents ?? []).map((agent) => ({
      id: `agent-${agent.id}`,
      label: <AgentLabel agent={agent} />,
      open: () => void make(() => startSession(agent.id)),
    })),
  ]
  if (agents?.length === 0 && !isRemote) {
    sessions.push({
      id: 'set-up',
      label: <OfferLabel icon={<BotIcon className="size-4" />} name={t.common.setUpAgent} />,
      open: () => showSettings('agents'),
    })
  }
  const others: Offer[] = [
    {
      id: 'terminal',
      label: (
        <OfferLabel
          icon={<ToolIcon toolId="shell" className="size-4" />}
          name={getTool('shell').label}
        />
      ),
      open: () => newTerminalSession(projectRoot, worktreePath),
    },
    {
      id: 'browser',
      label: <OfferLabel icon={<GlobeIcon className="size-4" />} name={t.newTab.browser} />,
      open: () => openBrowser(folder, null, { focus: true }),
    },
    {
      id: 'new-markdown',
      label: <OfferLabel icon={<FilePlusIcon className="size-4" />} name={t.newTab.newMarkdown} />,
      open: () => void make(newMarkdown),
    },
    {
      id: 'open-file',
      label: <OfferLabel icon={<SearchIcon className="size-4" />} name={t.newTab.openFile} />,
      open: () => startOpeningFile(folder, paneId),
      prepare: () => lookAtFolder(folder),
    },
  ]
  const offers = [...sessions, ...others]

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return
    const digit = digitOf(event)
    if (digit !== null) {
      event.preventDefault()
      if (blocker === null) offers[digit - 1]?.open?.()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const pills = [...event.currentTarget.querySelectorAll<HTMLElement>('button:enabled')]
    const at = pills.findIndex((pill) => pill === document.activeElement)
    const down = event.key === 'ArrowDown'
    const next = at === -1 ? (down ? 0 : -1) : (at + (down ? 1 : -1)) % pills.length
    pills.at(next)?.focus()
  }

  return (
    <div
      role="group"
      aria-label={t.newTab.title}
      tabIndex={-1}
      className="min-h-0 flex-1 overflow-y-auto bg-background text-foreground outline-none"
      // What is picked opens in the focused pane, which this one is then, also
      // when the Tab key brought the keyboard focus here.
      onFocus={() => {
        if (!focused) focusPane(strip, paneId)
      }}
      onKeyDown={onKeyDown}
      data-new-tab={id}
      data-testid="new-tab-page"
    >
      <div className="flex min-h-full items-center justify-center px-4 py-6">
        <div className="flex w-80 max-w-full flex-col gap-2">
          {offers.map((offer, index) => (
            <Pill
              key={offer.id}
              offer={offer}
              digit={index + 1}
              apart={index > 0 && index === sessions.length}
              disabled={blocker !== null}
            />
          ))}
          {blocker !== null && (
            <p
              className="pt-2 text-center text-[13px] text-pretty wrap-anywhere text-muted-foreground"
              data-testid="new-tab-blocker"
            >
              {blocker}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
