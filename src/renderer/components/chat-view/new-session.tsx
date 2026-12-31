import {
  BotIcon,
  ComputerIcon,
  ComputerTerminal01Icon,
  GitBranchIcon,
  LaptopIcon,
  PlusSignIcon,
  SearchIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { defaultEffortOf, impliedModel } from '../../../shared/agent-models'
import { isChatPicture, picturesOf, withPictures } from '../../../shared/chat-view-pictures'
import { agentsChecking, chatAgent } from '../../../shared/chats'
import { thisComputerName } from '../../../shared/file-manager'
import type { PanelFolder } from '../../../shared/files'
import { canRun, findProvider, OWN_PROVIDER_IDS } from '../../../shared/providers'
import { isRemotePath, parseRemotePath, remotePath } from '../../../shared/remote'
import { searchable } from '../../../shared/search'
import { initialWorktreeChoices } from '../../../shared/worktrees'
import { useProjectAgentChoices } from '../../lib/agent-choices'
import { api } from '../../lib/api'
import { CHAT_READERS } from '../../lib/chat-readers'
import { useMessages } from '../../lib/messages'
import { toast } from '../../lib/toast'
import { cn } from '../../lib/utils'
import {
  focusOffers,
  isFolderMissing,
  offersId,
  placeBranch,
  useAppStore,
  warnAboutWorktree,
} from '../../store/app-store'
import { setChatDraft, useChatViews } from '../../store/chat-view-store'
import { startPage } from '../../store/page-history'
import { useRemoteStore } from '../../store/remote-store'
import { droppedPathsText } from '../../terminal/dropped-paths'
import { computerConnectionText } from '../computer-group'
import { Icon } from '../icon'
import { ProjectGlyph } from '../project-glyph'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Popover, PopoverTrigger } from '../ui/popover'
import { useComputers } from '../use-sidebar-project'
import { lastCommandsOf } from './command-menu'
import { MessageBox } from './composer'
import {
  CONTROL,
  KEEPS_KEYBOARD,
  MessageDock,
  OVER_BOX,
  OverBox,
  SymbolButton,
  useOverBox,
} from './message-dock'
import { ModelPicker, type PickedModel } from './model-picker'
import { Usage } from './usage'

const CHIP =
  'flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-full px-2 text-[0.8125rem] whitespace-nowrap text-foreground/85 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-accent data-popup-open:text-foreground'
const ITEM = 'gap-2 rounded-lg px-2.5 py-1.5'

/** Pending new worktree choice selected in the upper layer before the first message is sent. */
interface PendingWorktree {
  base: string
  fromWorktreePath: string | null
}

function pathThere(path: string): string {
  return parseRemotePath(path)?.path ?? path
}

/** Why nothing can start in a folder right now: missing folder or offline remote computer. */
function useStartBlocker(folder: PanelFolder): string | null {
  const t = useMessages()
  const missing = useAppStore((state) => isFolderMissing(state, folder))
  const computerId = parseRemotePath(folder.projectRoot)?.computerId
  const computer = useComputers().find(({ id }) => id === computerId)
  const connection = computer === undefined ? null : computerConnectionText(computer)
  if (connection !== null || !missing) return connection
  return folder.worktreePath === null
    ? t.projects.folderMissing(pathThere(folder.projectRoot))
    : t.worktrees.folderMissingAt(pathThere(folder.worktreePath))
}

/** Which computer the new session runs on. */
function ComputerChip({
  computerId,
  onPickComputer,
}: {
  computerId: string | null
  onPickComputer: (next: string | null) => void
}) {
  const t = useMessages()
  const computers = useComputers()
  const openAddComputer = useRemoteStore((state) => state.openAddComputer)
  const [button, { anchor, field }] = useOverBox({ over: 'start' })

  const current = computerId === null ? null : computers.find((c) => c.id === computerId)
  const here = thisComputerName(api.platform)
  const label = current?.name ?? here
  const value = computerId ?? 'here'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        ref={button}
        className={cn(CHIP, 'shrink-0')}
        data-testid="start-computer"
        {...KEEPS_KEYBOARD}
      >
        <Icon icon={computerId === null ? LaptopIcon : ComputerIcon} className="size-4 shrink-0" />
        <span className="truncate">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        anchor={anchor}
        side="top"
        align="start"
        sideOffset={8}
        className={cn('w-56', OVER_BOX)}
        finalFocus={field}
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(picked) => onPickComputer(picked === 'here' ? null : String(picked))}
        >
          <DropdownMenuRadioItem value="here" closeOnClick className={cn(ITEM, 'pr-8')}>
            <Icon icon={LaptopIcon} className="text-muted-foreground" />
            <span className="min-w-0 truncate">{here}</span>
          </DropdownMenuRadioItem>
          {computers.map((computer) => {
            const offline = computer.connection !== 'connected'
            return (
              <DropdownMenuRadioItem
                key={computer.id}
                value={computer.id}
                disabled={offline || computer.projects.length === 0}
                closeOnClick
                className={cn(ITEM, 'pr-8')}
              >
                <Icon icon={ComputerIcon} className="text-muted-foreground" />
                <span className="min-w-0 truncate">{computer.name}</span>
                {offline && (
                  <span className="absolute right-2.5 text-xs text-muted-foreground">
                    {t.computers.states[computer.connection]}
                  </span>
                )}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={ITEM} onClick={() => openAddComputer()}>
          <Icon icon={PlusSignIcon} className="text-muted-foreground" />
          {t.computers.addComputer}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ProjectLine({
  lit,
  onPoint,
  onTake,
  children,
}: {
  lit: boolean
  onPoint: () => void
  onTake: () => void
  children: ReactNode
}) {
  return (
    <div
      role="option"
      aria-selected={lit}
      className={cn(
        'flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm',
        lit && 'bg-accent',
      )}
      onMouseMove={onPoint}
      onClick={onTake}
      {...KEEPS_KEYBOARD}
    >
      {children}
    </div>
  )
}

/** Which project on the selected computer the new session runs in. */
function ProjectChip({
  computerId,
  projectRoot,
  onPickProject,
}: {
  computerId: string | null
  projectRoot: string
  onPickProject: (root: string) => void
}) {
  const t = useMessages()
  const ownProjects = useAppStore((state) => state.projects)
  const addProject = useAppStore((state) => state.addProject)
  const computers = useComputers()
  const [button, place] = useOverBox({ over: 'start' })
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string | null>(null)

  const projects = useMemo(() => {
    if (computerId === null) {
      return ownProjects.map((p) => ({ root: p.root, name: p.name, icon: p.icon }))
    }
    const computer = computers.find((c) => c.id === computerId)
    return (computer?.projects ?? []).map((p) => ({
      root: remotePath(computerId, p.root),
      name: p.name,
      icon: p.icon,
    }))
  }, [computerId, ownProjects, computers])

  const current = projects.find((p) => p.root === projectRoot) ?? projects[0]
  const wanted = searchable(query.trim())
  const found = projects.filter(({ name }) => wanted === '' || searchable(name).includes(wanted))
  const roots = found.map(({ root }) => root)
  const lit =
    chosen !== null && roots.includes(chosen)
      ? chosen
      : query === '' && roots.includes(projectRoot)
        ? projectRoot
        : roots[0]

  const take = (root: string) => {
    onPickProject(root)
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || lit === undefined) return
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step !== 0) setChosen(roots[(roots.indexOf(lit) + step + roots.length) % roots.length]!)
    else if (event.key === 'Enter') take(lit)
    else return
    event.preventDefault()
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setQuery('')
        setChosen(null)
      }}
    >
      <PopoverTrigger
        ref={button}
        className={cn(CHIP, 'max-w-44 shrink-0')}
        data-testid="start-project"
        {...KEEPS_KEYBOARD}
      >
        <ProjectGlyph icon={current?.icon ?? null} />
        <span className="truncate">{current?.name ?? projectRoot}</span>
      </PopoverTrigger>
      <OverBox
        place={place}
        align="start"
        className="w-64 overflow-hidden"
        data-testid="start-projects"
      >
        <label className="flex h-9 shrink-0 items-center gap-2 border-b px-3.5">
          <Icon icon={SearchIcon} className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setChosen(null)
            }}
            onKeyDown={onKeyDown}
            placeholder={t.chatView.searchProjects}
            aria-label={t.chatView.searchProjects}
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
        </label>
        <div className="max-h-72 overflow-y-auto p-1" role="listbox">
          {found.map(({ root, name, icon }) => (
            <ProjectLine
              key={root}
              lit={root === lit}
              onPoint={() => setChosen(root)}
              onTake={() => take(root)}
            >
              <ProjectGlyph icon={icon} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {root === projectRoot && <Icon icon={Tick02Icon} className="size-4 shrink-0" />}
            </ProjectLine>
          ))}
          {found.length === 0 && (
            <div className="flex h-8 items-center px-2.5 text-sm text-muted-foreground">
              {t.common.noMatches}
            </div>
          )}
        </div>
        {computerId === null && (
          <div className="shrink-0 border-t p-1">
            <button
              type="button"
              className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-sm outline-none hover:bg-accent focus-visible:bg-accent"
              onClick={() => {
                setOpen(false)
                void addProject().then((created) => {
                  if (created !== null) onPickProject(created.root)
                })
              }}
              {...KEEPS_KEYBOARD}
            >
              <Icon icon={PlusSignIcon} className="size-4 shrink-0 text-muted-foreground" />
              {t.chatView.createProject}
            </button>
          </div>
        )}
      </OverBox>
    </Popover>
  )
}

/** Which branch / worktree of the project it runs in, or a brand-new worktree from a base branch. */
function PlaceChip({
  projectRoot,
  worktreePath,
  pendingWorktree,
  onPickWorktree,
  onPickNewWorktree,
}: {
  projectRoot: string
  worktreePath: string | null
  pendingWorktree: PendingWorktree | null
  onPickWorktree: (worktreePath: string | null) => void
  onPickNewWorktree: (pending: PendingWorktree) => void
}) {
  const t = useMessages()
  const mainBranch = useAppStore((state) => placeBranch(state, projectRoot, null))
  const worktrees = useAppStore((state) => state.worktrees[projectRoot])
  const [button, { anchor, field }] = useOverBox({ over: 'start' })
  const [open, setOpen] = useState(false)

  const places = useMemo(() => {
    const items: Array<{
      key: string
      worktreePath: string | null
      label: string
      branch: string | null
    }> = []
    if (mainBranch !== null) {
      items.push({ key: 'main', worktreePath: null, label: mainBranch, branch: mainBranch })
    }
    for (const wt of worktrees ?? []) {
      if (wt.missing || wt.deleting) continue
      items.push({
        key: wt.path,
        worktreePath: wt.path,
        label: wt.branch ?? wt.displayName,
        branch: wt.branch,
      })
    }
    return items
  }, [mainBranch, worktrees])

  const baseOptions = useMemo(() => {
    const seen = new Set<string>()
    const options: Array<{ branch: string; fromWorktreePath: string | null }> = []
    for (const item of places) {
      if (item.branch === null || seen.has(item.branch)) continue
      seen.add(item.branch)
      options.push({ branch: item.branch, fromWorktreePath: item.worktreePath })
    }
    return options
  }, [places])

  if (places.length === 0) return null

  const activePlace = places.find((p) => p.worktreePath === worktreePath) ?? places[0]!
  const isNew = pendingWorktree !== null
  const defaultBase = activePlace.branch ?? baseOptions[0]?.branch ?? null
  const defaultFrom =
    activePlace.branch !== null
      ? activePlace.worktreePath
      : (baseOptions[0]?.fromWorktreePath ?? null)
  const shownBase = isNew ? pendingWorktree.base : defaultBase

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        ref={button}
        className={CHIP}
        data-testid="start-place"
        {...KEEPS_KEYBOARD}
      >
        <Icon icon={GitBranchIcon} className="size-4 shrink-0" />
        {isNew ? (
          <>
            <span className="shrink-0 whitespace-nowrap">{t.chatView.newWorktreeChip}</span>
            <span className="min-w-0 truncate text-muted-foreground">
              {t.worktrees.new.from(pendingWorktree.base)}
            </span>
          </>
        ) : (
          <span className="truncate">{activePlace.label}</span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        anchor={anchor}
        side="top"
        align="start"
        sideOffset={8}
        className={cn('w-64', OVER_BOX)}
        finalFocus={field}
      >
        <DropdownMenuRadioGroup value={isNew ? '' : activePlace.key}>
          {places.map((each) => (
            <DropdownMenuRadioItem
              key={each.key}
              value={each.key}
              closeOnClick
              className={cn(ITEM, 'pr-8')}
              onClick={() => {
                onPickWorktree(each.worktreePath)
                setOpen(false)
              }}
            >
              <Icon icon={GitBranchIcon} className="shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">{each.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {shownBase !== null && (
          <>
            <DropdownMenuSeparator />
            {baseOptions.length <= 1 ? (
              <DropdownMenuItem
                className={ITEM}
                onClick={() => {
                  onPickNewWorktree({ base: shownBase, fromWorktreePath: defaultFrom })
                  setOpen(false)
                }}
                data-testid="start-new-worktree"
              >
                <Icon icon={PlusSignIcon} className="shrink-0 text-muted-foreground" />
                <span className="shrink-0 whitespace-nowrap">{t.chatView.newWorktree}</span>
                {isNew && <Icon icon={Tick02Icon} className="ml-auto shrink-0" />}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger
                  className={cn(ITEM, '*:last:ml-0')}
                  onClick={() => {
                    onPickNewWorktree({
                      base: shownBase,
                      fromWorktreePath: isNew ? pendingWorktree.fromWorktreePath : defaultFrom,
                    })
                    setOpen(false)
                  }}
                  data-testid="start-new-worktree"
                >
                  <Icon icon={PlusSignIcon} className="shrink-0 text-muted-foreground" />
                  <span className="shrink-0 whitespace-nowrap">{t.chatView.newWorktree}</span>
                  <span className="ml-auto min-w-0 truncate text-muted-foreground!">
                    {t.worktrees.new.from(shownBase)}
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className={cn('w-56', OVER_BOX)}>
                  <DropdownMenuRadioGroup value={isNew ? pendingWorktree.base : ''}>
                    {baseOptions.map((opt) => (
                      <DropdownMenuRadioItem
                        key={opt.branch}
                        value={opt.branch}
                        closeOnClick
                        className={cn(ITEM, 'pr-8')}
                        onClick={() => {
                          onPickNewWorktree({
                            base: opt.branch,
                            fromWorktreePath: opt.fromWorktreePath,
                          })
                          setOpen(false)
                        }}
                      >
                        <span className="min-w-0 truncate">{t.worktrees.new.from(opt.branch)}</span>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The new-session page in place of `StartPage`: the E-design message box with
 * the upper layer (computer, project, branch or new worktree), model/agent
 * picker, and tray (0% context, live memory, disabled terminal toggle). The
 * agent only starts once the user sends their first message.
 */
export function NewSessionPage({ folder, focused }: { folder: PanelFolder; focused: boolean }) {
  const t = useMessages()
  const page = useRef<HTMLDivElement>(null)
  const id = offersId(startPage(folder))
  const computerId = parseRemotePath(folder.projectRoot)?.computerId ?? null
  const blocker = useStartBlocker(folder)

  const tools = useAppStore((state) => state.tools)
  const providersState = useAppStore((state) => state.providers)
  const catalogs = useAppStore((state) => state.modelCatalogs)
  const agentsState = useAppStore((state) => state.agents)
  const ownProjects = useAppStore((state) => state.projects)
  const computers = useComputers()
  const showStart = useAppStore((state) => state.showStart)
  const showSidebarProject = useAppStore((state) => state.showSidebarProject)
  const showAgentSetup = useAppStore((state) => state.showAgentSetup)
  const newWorktreeSession = useAppStore((state) => state.newWorktreeSession)
  const openCreatedSession = useAppStore((state) => state.openCreatedSession)
  const projectAgents = useProjectAgentChoices(folder.projectRoot)

  const folderKey = `${folder.projectRoot}\0${folder.worktreePath ?? ''}`
  const [pendingWorktreeEntry, setPendingWorktreeEntry] = useState<
    (PendingWorktree & { folderKey: string }) | null
  >(null)
  const pendingWorktree =
    pendingWorktreeEntry?.folderKey === folderKey ? pendingWorktreeEntry : null
  const setPendingWorktree = (next: PendingWorktree | null) =>
    setPendingWorktreeEntry(next === null ? null : { ...next, folderKey })
  const [commandsOpen, setCommandsOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [pickedOverride, setPickedOverride] = useState<PickedModel | null>(null)

  const defaultPicked = useMemo((): PickedModel | null => {
    if (isRemotePath(folder.projectRoot)) {
      const first = projectAgents?.[0]
      if (first === undefined) return null
      return {
        agentId: first.id,
        harness: first.harness,
        providerId: OWN_PROVIDER_IDS[first.harness],
        model: first.model,
        effort: first.effort,
      }
    }
    if (agentsChecking(tools, providersState) || providersState === null) return null
    const agent = chatAgent(tools, providersState, null)
    if (agent === null) return null
    const provider = findProvider(providersState.providers, agent.providerId)
    const providerId =
      provider !== undefined && canRun(provider, agent.harness)
        ? provider.id
        : OWN_PROVIDER_IDS[agent.harness]
    const resolvedProvider = findProvider(providersState.providers, providerId)
    const harnessState = agentsState?.agents.find((a) => a.id === agent.harness)
    const model =
      agent.model ?? impliedModel(agent.harness, resolvedProvider, harnessState, catalogs)
    const effort =
      agent.effort ??
      defaultEffortOf(agent.harness, model, resolvedProvider, harnessState, catalogs)
    return { agentId: agent.id, harness: agent.harness, providerId, model, effort }
  }, [folder.projectRoot, projectAgents, tools, providersState, agentsState, catalogs])

  const picked = pickedOverride ?? defaultPicked
  const draftPlace = `new:${folder.projectRoot}`

  useLayoutEffect(() => {
    if (focused) focusOffers(id)
  }, [focused, id])

  const listCommands = useCallback(
    async () => (picked === null ? [] : lastCommandsOf(picked.harness)),
    [picked],
  )

  const addLocalFiles = (files: readonly File[]) => {
    const paths = files.map((file) => api.pathForFile(file)).filter((p) => p !== '')
    if (paths.length === 0) return
    const others = paths.filter((p) => !isChatPicture(p))
    const text = droppedPathsText(others, api.droppedPathQuoting)
    const pics = paths.filter(isChatPicture)
    const draft = useChatViews.getState().drafts[draftPlace] ?? ''
    const { text: currentText, pictures } = picturesOf(draft)
    const nextText =
      text === '' ? currentText : currentText === '' ? text : `${currentText} ${text}`
    setChatDraft(draftPlace, withPictures(nextText, [...new Set([...pictures, ...pics])]))
  }

  const onDrop = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return
    const files = Array.from(event.dataTransfer.files)
    if (files.length === 0) return
    event.preventDefault()
    addLocalFiles(files)
  }

  const onPaste = (event: ClipboardEvent) => {
    const files = Array.from(event.clipboardData.files)
    if (files.length === 0) return
    const copied = files.some((file) => api.pathForFile(file) !== '')
    if (!copied && event.clipboardData.getData('text/plain') !== '') return
    event.preventDefault()
    addLocalFiles(files)
  }

  const onPickComputer = (nextComputerId: string | null) => {
    if (nextComputerId === computerId) return
    setPendingWorktree(null)
    setPickedOverride(null)
    if (nextComputerId === null) {
      const first = ownProjects[0]
      if (first !== undefined) {
        showSidebarProject(first.root)
        showStart({ projectRoot: first.root, worktreePath: null })
      }
      return
    }
    const target = computers.find((c) => c.id === nextComputerId)
    const first = target?.projects[0]
    if (first !== undefined) {
      const root = remotePath(nextComputerId, first.root)
      showSidebarProject(root)
      showStart({ projectRoot: root, worktreePath: null })
    }
  }

  const onPickProject = (root: string) => {
    if (root === folder.projectRoot) return
    setPendingWorktree(null)
    showSidebarProject(root)
    showStart({ projectRoot: root, worktreePath: null })
  }

  const onPickWorktree = (worktreePath: string | null) => {
    setPendingWorktree(null)
    if (worktreePath === folder.worktreePath) return
    showStart({ projectRoot: folder.projectRoot, worktreePath })
  }

  const onSend = async () => {
    if (sending || blocker !== null || picked === null || picked.agentId === null) return
    const text = (useChatViews.getState().drafts[draftPlace] ?? '').trimEnd()
    if (text === '') return
    const sentAt = Date.now()
    setSending(true)
    setChatDraft(draftPlace, '')

    const sessionOverrides = {
      firstMessage: text,
      providerId: picked.providerId,
      model: picked.model,
      effort: picked.effort,
    }

    let openedId: string | null = null
    try {
      if (pendingWorktree !== null) {
        let nested: Array<{ relativePath: string; base: string }> = []
        const optsResult = await api
          .getNewWorktreeOptions(folder.projectRoot, pendingWorktree.fromWorktreePath ?? undefined)
          .catch(() => null)
        if (optsResult?.ok) {
          const initial = initialWorktreeChoices(optsResult.options)
          nested = Object.entries(initial.nested)
            .filter(([, choice]) => choice.included && choice.base !== null)
            .map(([relativePath, choice]) => ({ relativePath, base: choice.base! }))
        }
        const created = await api.createWorktree({
          projectRoot: folder.projectRoot,
          name: '',
          agentId: picked.agentId,
          base: pendingWorktree.base,
          nested,
          session: sessionOverrides,
        })
        if (!created.ok) {
          toast.error(t.worktrees.couldNotCreate, { description: created.message })
          setChatDraft(draftPlace, text)
          return
        }
        if (created.warning) warnAboutWorktree(created.warning)
        openedId = openCreatedSession(created.session, {
          firstMessage: text,
          railSentAt: sentAt,
        })
      } else {
        openedId = await newWorktreeSession(
          folder.projectRoot,
          folder.worktreePath,
          picked.agentId,
          { ...sessionOverrides, railSentAt: sentAt },
        )
        if (openedId === null) {
          setChatDraft(draftPlace, text)
          return
        }
      }
      // Move anything typed while the session was being created into the session's own draft.
      if (openedId !== null) {
        const extra = useChatViews.getState().drafts[draftPlace] ?? ''
        if (extra !== '') {
          setChatDraft(draftPlace, '')
          setChatDraft(openedId, extra)
        }
      }
    } finally {
      setSending(false)
    }
  }

  const noAgents =
    !isRemotePath(folder.projectRoot) &&
    !agentsChecking(tools, providersState) &&
    projectAgents?.length === 0
  const takesAllCommands =
    picked !== null && picked.harness !== 'antigravity'
      ? CHAT_READERS[picked.harness].takesAllCommands
      : false

  return (
    <div
      ref={page}
      role="group"
      aria-label={t.common.newSession}
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground outline-none"
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDrop={onDrop}
      onPaste={onPaste}
      onClick={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest('button, input, textarea, label, a[href]') !== null
        ) {
          return
        }
        page.current
          ?.querySelector<HTMLElement>('[data-chat-field]')
          ?.focus({ preventScroll: true })
      }}
      data-offers={id}
      data-testid="start-page"
    >
      <div className="min-h-0 flex-1" />
      <div className="@container/message shrink-0">
        <div className="mx-auto w-full max-w-3xl px-5 pb-3.5">
          {blocker !== null && (
            <p
              className="px-3.5 pb-2.5 text-center text-[0.8125rem] text-pretty wrap-anywhere text-muted-foreground"
              data-testid="start-page-blocker"
            >
              {blocker}
            </p>
          )}
          <MessageDock
            behind={
              <div
                className="relative -mx-0.75"
                style={{ height: 40 }}
                data-dock-start=""
                data-testid="start-rail"
              >
                <div
                  className={cn(
                    'message-start-surface absolute inset-x-0 top-0 rounded-t-2xl',
                    commandsOpen && 'invisible',
                  )}
                  style={{ height: 60 }}
                >
                  <div className="flex h-10 items-center gap-2 px-2">
                    <ComputerChip computerId={computerId} onPickComputer={onPickComputer} />
                    <ProjectChip
                      computerId={computerId}
                      projectRoot={folder.projectRoot}
                      onPickProject={onPickProject}
                    />
                    <PlaceChip
                      projectRoot={folder.projectRoot}
                      worktreePath={folder.worktreePath}
                      pendingWorktree={pendingWorktree}
                      onPickWorktree={onPickWorktree}
                      onPickNewWorktree={setPendingWorktree}
                    />
                  </div>
                </div>
              </div>
            }
            tray={
              <>
                <span className="flex-1" />
                <Usage session={null} />
                <SymbolButton
                  icon={ComputerTerminal01Icon}
                  label={t.chatView.showTerminal}
                  disabled
                  data-testid="chat-to-terminal"
                />
              </>
            }
          >
            <MessageBox
              place={draftPlace}
              placeholder={t.chatView.message}
              listCommands={listCommands}
              takesAllCommands={takesAllCommands}
              disabled={blocker !== null || sending || picked === null}
              onCommandsOpenChange={setCommandsOpen}
              onSend={() => void onSend()}
              onFiles={addLocalFiles}
              end={
                noAgents ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className={cn(CONTROL, 'h-7 rounded-full px-2.5 text-foreground')}
                    onClick={showAgentSetup}
                    data-testid="start-page-set-up"
                    {...KEEPS_KEYBOARD}
                  >
                    <Icon icon={BotIcon} className="size-4" />
                    {t.common.setUpAgent}
                  </Button>
                ) : picked !== null ? (
                  <ModelPicker
                    fresh
                    projectRoot={folder.projectRoot}
                    current={picked}
                    onPickModel={(next) => setPickedOverride(next)}
                    onPickEffort={(effort) =>
                      setPickedOverride((prev) => ({ ...(prev ?? picked), effort }))
                    }
                  />
                ) : null
              }
            />
          </MessageDock>
        </div>
      </div>
    </div>
  )
}
