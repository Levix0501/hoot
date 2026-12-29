import { BotIcon, FilePlusIcon, InternetIcon, SearchIcon } from '@hugeicons/core-free-icons'
import { useLayoutEffect, type KeyboardEvent, type ReactNode } from 'react'
import type { PanelFolder } from '../../shared/files'
import { isRemotePath, parseRemotePath } from '../../shared/remote'
import { digitOf } from '../../shared/session-shortcuts'
import { getTool } from '../../shared/tools'
import { useProjectAgentChoices, type AgentChoice } from '../lib/agent-choices'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { focusOffers, isFolderMissing, offersId, useAppStore } from '../store/app-store'
import { useFilesStore } from '../store/files-store'
import { lookAtFolder } from '../store/folder-listing'
import { newTabPage, startPage } from '../store/page-history'
import { computerConnectionText } from './computer-group'
import { Icon } from './icon'
import { MarkedAgentIcon } from './provider-icon'
import { ToolIcon } from './tool-icon'
import { Kbd } from './ui/kbd'
import { useOneAtATime } from './use-one-at-a-time'
import { useComputers } from './use-sidebar-project'

const PILL = 'h-9 w-full min-w-0 rounded-full border'

/** What can open in a page's place: an agent's session, a Terminal session, a web page or a file. */
interface Offer {
  /** Its test id's end. */
  id: string
  label: ReactNode
  /** Opens it; `null` for an agent still being checked for. */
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
        <span className={cn('min-w-0 truncate', mono && 'font-mono text-[0.8125rem]')}>{name}</span>
        {effort !== null && (
          <span className="shrink-0 font-mono text-[0.8125rem] text-muted-foreground">
            {effort}
          </span>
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
  disabled,
  testId,
}: {
  offer: Offer
  digit: number
  disabled: boolean
  /** The start of its test id. */
  testId: string
}) {
  if (open === null) return <div className={PILL} data-testid={`${testId}-place`} />
  const key = digit <= 9 ? String(digit) : undefined
  return (
    <button
      type="button"
      className={cn(
        PILL,
        'flex cursor-pointer items-center gap-2.5 ps-3.5 pe-1.5 text-left text-sm transition-colors outline-none select-none hover:bg-accent focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
      )}
      disabled={disabled}
      onClick={open}
      onPointerEnter={prepare}
      aria-keyshortcuts={key}
      data-testid={`${testId}-${id}`}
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

/**
 * A page that offers what can open in a folder: a column of pills in the
 * middle of it. One is picked by a click or by the digit on it; the arrow keys
 * go from one to the next. While nothing can open in the folder, a line under
 * them says why. The page takes the keyboard focus while the user is there.
 */
function OffersPage({
  id,
  folder,
  title,
  offers,
  focused,
  testId,
}: {
  /** What the page is found by, to give it the keyboard focus (see `offersId`). */
  id: string
  folder: PanelFolder
  title: string
  offers: readonly Offer[]
  focused: boolean
  testId: string
}) {
  const blocker = useBlocker(folder)

  useLayoutEffect(() => {
    if (focused) focusOffers(id)
  }, [focused, id])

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
      aria-label={title}
      tabIndex={-1}
      className="min-h-0 flex-1 overflow-y-auto bg-background text-foreground outline-none fade-y-4 before:-mb-4 after:-mt-4"
      onKeyDown={onKeyDown}
      data-offers={id}
      data-testid={testId}
    >
      <div className="flex min-h-full items-center justify-center px-4 py-6">
        <div className="flex w-80 max-w-full flex-col gap-2">
          {offers.map((offer, index) => (
            <Pill
              key={offer.id}
              offer={offer}
              digit={index + 1}
              disabled={blocker !== null}
              testId={testId}
            />
          ))}
          {blocker !== null && (
            <p
              className="pt-2 text-center text-[0.8125rem] text-pretty wrap-anywhere text-muted-foreground"
              data-testid={`${testId}-blocker`}
            >
              {blocker}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * The page an agent's session is started from, on the main area's left side:
 * it offers the agents, titled as in the menus. While they are being found, as
 * when Hoot has just started, blank pills hold their places.
 */
export function StartPage({ folder, focused }: { folder: PanelFolder; focused: boolean }) {
  const t = useMessages()
  const agents = useProjectAgentChoices(folder.projectRoot)
  const enabled = useAppStore(
    (state) => state.providers?.agents.filter((agent) => agent.enabled).length ?? 0,
  )
  const newWorktreeSession = useAppStore((state) => state.newWorktreeSession)
  const showSettings = useAppStore((state) => state.showSettings)
  // A session is made before it takes the page's place: a second click
  // meanwhile makes no other.
  const make = useOneAtATime()

  const isRemote = isRemotePath(folder.projectRoot)
  const places = agents === null && !isRemote ? Math.max(1, enabled) : 0
  const offers: Offer[] = [
    ...Array.from({ length: places }, (_, place) => ({
      id: `place-${place}`,
      label: null,
      open: null,
    })),
    ...(agents ?? []).map((agent) => ({
      id: `agent-${agent.id}`,
      label: <AgentLabel agent={agent} />,
      open: () =>
        void make(() => newWorktreeSession(folder.projectRoot, folder.worktreePath, agent.id)),
    })),
  ]
  if (agents?.length === 0 && !isRemote) {
    offers.push({
      id: 'set-up',
      label: (
        <OfferLabel icon={<Icon icon={BotIcon} className="size-4" />} name={t.common.setUpAgent} />
      ),
      open: () => showSettings('agents'),
    })
  }
  return (
    <OffersPage
      id={offersId(startPage(folder))}
      folder={folder}
      title={t.common.newSession}
      offers={offers}
      focused={focused}
      testId="start-page"
    />
  )
}

/**
 * The page of a new tab: it offers a Terminal session, a web page, a new
 * Markdown file and a file of the folder's, which open in the tab's place.
 */
export function NewTabPage({
  folder,
  id,
  paneId,
  focused,
}: {
  folder: PanelFolder
  /** The tab's. */
  id: string
  /** The pane that shows it. */
  paneId: string
  focused: boolean
}) {
  const t = useMessages()
  const newTerminalSession = useAppStore((state) => state.newTerminalSession)
  const openBrowser = useAppStore((state) => state.openBrowser)
  const createMarkdown = useFilesStore((state) => state.createMarkdown)
  const openFile = useAppStore((state) => state.openFile)
  const startOpeningFile = useAppStore((state) => state.startOpeningFile)
  // A new file is made before it takes the page's place: a second click
  // meanwhile makes no other.
  const make = useOneAtATime()
  const newMarkdown = async () => {
    const path = await createMarkdown(folder)
    if (path !== null) openFile(folder, path, { focus: true, paneId })
  }

  const offers: Offer[] = [
    {
      id: 'terminal',
      label: (
        <OfferLabel
          icon={<ToolIcon toolId="shell" className="size-4" />}
          name={getTool('shell').label}
        />
      ),
      open: () => newTerminalSession(folder.projectRoot, folder.worktreePath),
    },
    {
      id: 'browser',
      label: (
        <OfferLabel
          icon={<Icon icon={InternetIcon} className="size-4" />}
          name={t.newTab.browser}
        />
      ),
      open: () => openBrowser(folder, null, { focus: true }),
    },
    {
      id: 'new-markdown',
      label: (
        <OfferLabel
          icon={<Icon icon={FilePlusIcon} className="size-4" />}
          name={t.newTab.newMarkdown}
        />
      ),
      open: () => void make(newMarkdown),
    },
    {
      id: 'open-file',
      label: (
        <OfferLabel icon={<Icon icon={SearchIcon} className="size-4" />} name={t.newTab.openFile} />
      ),
      open: () => startOpeningFile(folder, paneId),
      prepare: () => lookAtFolder(folder),
    },
  ]
  return (
    <OffersPage
      id={offersId(newTabPage(folder, id))}
      folder={folder}
      title={t.newTab.title}
      offers={offers}
      focused={focused}
      testId="new-tab"
    />
  )
}
