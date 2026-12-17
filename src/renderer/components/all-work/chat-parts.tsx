import { Combobox as ComboboxPrimitive } from '@base-ui/react'
import {
  FileIcon,
  FolderIcon,
  PaperclipIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react'
import {
  cloneElement,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react'
import type { ChatMedia, ChatMediaPick } from '../../../shared/issue-chat'
import { agentName } from '../../../shared/providers'
import { api } from '../../lib/api'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import {
  chatMediaUrl,
  loadChatMedia,
  pickedProject,
  subscribeChatMedia,
  useIssueChat,
  type QueuedAgent,
} from '../../store/issue-chat-store'
import { Button } from '../ui/button'
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxGroup,
  ComboboxItem,
  ComboboxList,
  ComboboxSeparator,
} from '../ui/combobox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'

/** Enter, but not the one that picks a word from an input method's list. */
export const isEnter = (event: KeyboardEvent): boolean =>
  event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229

/** The first field of the chat's box: what is said to the agent, or the title of the issue written by hand. */
export const chatField = (): HTMLTextAreaElement | null =>
  document.querySelector<HTMLTextAreaElement>(
    '[data-testid=chat-composer], [data-testid=manual-title]',
  )

/** Puts the keyboard back in the chat's box. */
export const focusChat = (): void => chatField()?.focus()

/**
 * The box at the bottom of the chat, in either of its forms: a press on the
 * box around its fields writes in `field`.
 */
export function ChatBoxFrame({
  field,
  children,
  testId,
  ...props
}: {
  field: RefObject<HTMLElement | null>
  children: ReactNode
  testId: string
} & Pick<ComponentProps<'div'>, 'onKeyDownCapture' | 'onPasteCapture'>) {
  const dragging = useIssueChat((state) => state.dragging)
  return (
    <div
      className={cn(
        // Its tints are laid over the page's color, so that it hides the foot of the tray over it.
        'relative rounded-[25px] bg-background shadow-[0_0_0_1px_var(--border),0_2px_8px_0_#0000000a,0_4px_80px_8px_#00000006] [corner-shape:superellipse(1.5)] dark:bg-linear-to-b dark:from-input/30 dark:to-input/30 dark:shadow-[inset_0_0_0_1px_var(--border)]',
        dragging &&
          'bg-linear-to-b from-ring/8 to-ring/8 outline-2 -outline-offset-2 outline-ring/60 outline-dashed dark:from-ring/8 dark:to-ring/8',
      )}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return
        event.preventDefault()
        field.current?.focus()
      }}
      data-dragging={dragging || undefined}
      data-testid={testId}
      {...props}
    >
      <ComposingMedia />
      {children}
    </div>
  )
}

/** What is attached to the message, or the issue, being written. */
function ComposingMedia() {
  const composing = useIssueChat((state) => state.composing)
  if (composing.length === 0) return null
  return (
    <div className="flex flex-wrap gap-2.5 px-3.5 pt-3.5" data-testid="chat-composer-media">
      {composing.map((media) => (
        <Attached key={media.id} media={media} />
      ))}
    </div>
  )
}

/** Picks what to attach with an open dialog, then puts the keyboard back in the chat's box. */
const pickMedia = (pick: ChatMediaPick): void => {
  void useIssueChat.getState().pick(pick).then(focusChat)
}

/**
 * The paperclip, which picks files and folders to attach: in one dialog on
 * macOS, elsewhere from a menu of the two, as a dialog there picks either.
 */
export function AttachButton() {
  const button = {
    variant: 'ghost',
    size: 'icon-sm',
    className: 'shrink-0 rounded-full text-muted-foreground',
    'aria-label': 'Attach',
    'data-testid': 'chat-attach',
  } as const
  if (api.filesAndFoldersInOneDialog) {
    return (
      <Button
        {...button}
        // The box's field keeps the keyboard.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => pickMedia('any')}
      >
        <PaperclipIcon />
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button {...button} />}>
        <PaperclipIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-36" finalFocus={chatField}>
        <DropdownMenuItem onClick={() => pickMedia('files')} data-testid="chat-attach-files">
          <FileIcon className="text-muted-foreground" />
          Files…
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => pickMedia('folders')} data-testid="chat-attach-folders">
          <FolderIcon className="text-muted-foreground" />
          Folders…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Whether issues are written by the agent from what is said, or by hand, in
 * the page's part of the window's top row, which it does not drag.
 */
export function ModeToggle() {
  const mode = useIssueChat((state) => state.mode)
  return (
    <Tabs
      value={mode}
      onValueChange={(value) => {
        if (value !== 'agent' && value !== 'manual') return
        useIssueChat.getState().setMode(value)
        requestAnimationFrame(focusChat)
      }}
      className="shrink-0 [app-region:no-drag]"
    >
      <TabsList className="rounded-full group-data-horizontal/tabs:h-7">
        <TabsTrigger
          value="agent"
          className="rounded-full px-2.5 text-[13px] font-normal"
          data-testid="chat-mode-agent"
        >
          Agent
        </TabsTrigger>
        <TabsTrigger
          value="manual"
          className="rounded-full px-2.5 text-[13px] font-normal"
          data-testid="chat-mode-manual"
        >
          Manual
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}

/** An agent of this computer's, as an issue is queued for it, by its id; `null` once it is gone. */
export function queuedAgent(agentId: string): QueuedAgent | null {
  const { providers } = useAppStore.getState()
  const agent = providers?.agents.find((candidate) => candidate.id === agentId)
  if (providers === null || agent === undefined) return null
  return {
    id: agent.id,
    name: agentName(agent, providers),
    harness: agent.harness,
    providerId: agent.providerId,
  }
}

/** One of this computer's projects in `ProjectPicker`. */
interface ProjectOption {
  value: number
  label: string
}

/** The item at the end of `ProjectPicker`, which adds a project. */
const ADD_PROJECT: ProjectOption = { value: -1, label: 'Add Project…' }

/** What `ProjectPicker` lists: the projects, which scroll, then the item that adds one. */
interface ProjectGroup {
  value: 'projects' | 'add'
  items: ProjectOption[]
}

/** Whether the search of the `ProjectPicker` this is in finds any project. */
const useProjectFound = (): boolean =>
  ComboboxPrimitive.useFilteredItems<ProjectGroup>().some((group) => group.value === 'projects')

/**
 * The search field of `ProjectPicker`. Where it finds no project, Enter adds
 * none, until the arrows go to the item that adds one (`aimed`).
 */
function ProjectSearch({ aimed, onAim }: { aimed: boolean; onAim(): void }) {
  const found = useProjectFound()
  return (
    <ComboboxPrimitive.Input
      placeholder="Search projects"
      aria-label="Projects"
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') onAim()
        else if (isEnter(event) && !found && !aimed) {
          event.preventDefault()
          event.preventBaseUIHandler()
        }
      }}
      className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
      data-testid="chat-project-search"
    />
  )
}

/**
 * The item at the end of `ProjectPicker` that adds a project. Where the
 * search finds no project, it is highlighted on its own, but only looks so
 * once the arrows or the pointer go to it (`aimed`), as only then does Enter
 * pick it.
 */
function AddProjectItem({ aimed, onAim }: { aimed: boolean; onAim(): void }) {
  const found = useProjectFound()
  return (
    <ComboboxItem
      value={ADD_PROJECT}
      onPointerMove={onAim}
      className={cn(!found && !aimed && 'data-highlighted:bg-transparent')}
      data-testid="chat-add-project"
    >
      <PlusIcon className="text-muted-foreground" />
      {ADD_PROJECT.label}
    </ComboboxItem>
  )
}

/**
 * This computer's projects, to pick one from, with a search over their names
 * and, under them, an item that adds a project, whatever is searched for.
 * `trigger` opens it, showing `children`; without any project, it adds one
 * at once.
 */
function ProjectPicker({
  projectId,
  onChange,
  side,
  finalFocus,
  trigger,
  children,
}: {
  projectId: number | null
  onChange(projectId: number): void
  side: 'top' | 'bottom'
  finalFocus?: ComponentProps<typeof ComboboxContent>['finalFocus']
  trigger: ReactElement<Record<string, unknown>>
  children: ReactNode
}) {
  const projects = useAppStore((state) => state.projects)
  const addProject = useAppStore((state) => state.addProject)
  const { contains } = ComboboxPrimitive.useFilter()
  const [aimed, setAimed] = useState(false)
  const aim = () => setAimed(true)
  const groups = useMemo(
    (): ProjectGroup[] => [
      {
        value: 'projects',
        items: projects.map((project) => ({ value: project.id, label: project.name })),
      },
      { value: 'add', items: [ADD_PROJECT] },
    ],
    [projects],
  )
  if (projects.length === 0) {
    return cloneElement(trigger, { onClick: () => void addProject() }, children)
  }
  const selected = groups[0]!.items.find((option) => option.value === projectId) ?? null
  return (
    <Combobox
      items={groups}
      value={selected}
      onValueChange={(option: ProjectOption | null) => {
        if (option === ADD_PROJECT) void addProject()
        else if (option !== null && option.value !== projectId) onChange(option.value)
      }}
      filter={(option: ProjectOption, query, toString) =>
        option === ADD_PROJECT || contains(option, query, toString)
      }
      onInputValueChange={() => setAimed(false)}
      autoHighlight
    >
      {/* Without the chevron of the pickers that show a value: it adds one. */}
      <ComboboxPrimitive.Trigger render={trigger}>{children}</ComboboxPrimitive.Trigger>
      <ComboboxContent
        side={side}
        finalFocus={finalFocus}
        className="flex w-64 flex-col [app-region:no-drag]"
        data-testid="chat-project-picker"
      >
        <label className="flex h-9 shrink-0 items-center gap-2 px-2.5 text-sm">
          <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
          <ProjectSearch aimed={aimed} onAim={aim} />
        </label>
        <ComboboxSeparator className="mx-3 my-0" />
        <ComboboxList className="flex max-h-none min-h-0 flex-col overflow-visible p-0">
          {(group: ProjectGroup) =>
            group.value === 'projects' ? (
              <ComboboxGroup key="projects" items={group.items} className="flex min-h-0 flex-col">
                <div className="no-scrollbar max-h-63 min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1">
                  <ComboboxCollection>
                    {(option: ProjectOption) => (
                      <ComboboxItem
                        key={option.value}
                        value={option}
                        data-testid="chat-project-option"
                        data-project={option.value}
                      >
                        <FolderIcon className="text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate" data-user-text="">
                          {option.label}
                        </span>
                      </ComboboxItem>
                    )}
                  </ComboboxCollection>
                </div>
                <ComboboxSeparator className="mx-3 my-0" />
              </ComboboxGroup>
            ) : (
              <ComboboxGroup key="add" items={group.items} className="shrink-0 p-1">
                <AddProjectItem aimed={aimed} onAim={aim} />
              </ComboboxGroup>
            )
          }
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/**
 * The project an issue on a card, or the issue written by hand, is about,
 * one of the issue's properties, picked among this computer's projects in a
 * picker that opens on `side` of it.
 */
export function ProjectChip({
  projectId,
  onChange,
  side = 'bottom',
  testId,
}: {
  projectId: number | null
  onChange(projectId: number): void
  side?: 'top' | 'bottom'
  testId: string
}) {
  const project = useAppStore(
    (state) => state.projects.find((candidate) => candidate.id === projectId) ?? null,
  )
  return (
    <ProjectPicker
      projectId={project?.id ?? null}
      onChange={onChange}
      side={side}
      trigger={
        <Button
          variant="outline"
          size="xs"
          className="min-w-0 shrink rounded-full px-2.5"
          aria-label={project === null ? 'Project' : `Project: ${project.name}`}
          data-testid={testId}
          data-project={project?.id ?? ''}
        />
      }
    >
      <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate" data-user-text="">
        {project === null ? 'Project' : project.name}
      </span>
    </ProjectPicker>
  )
}

/**
 * The strip over the chat's box with the project picked there, which the
 * draft being talked about moves with to another. With the agent, it shows
 * none until one is picked, and the draft's own while there is one; by
 * hand, the first project until one is picked.
 */
export function ProjectTray() {
  const mode = useIssueChat((state) => state.mode)
  const chosen = useIssueChat((state) => state.projectId)
  // `undefined` while no draft is talked about.
  const drafted = useIssueChat(
    (state) =>
      state.cards.find((card) => card.id === state.active && card.stage === 'draft')?.projectId,
  )
  const byHand = useChatProjectId(drafted ?? chosen)
  const projects = useAppStore((state) => state.projects)
  const projectId =
    mode === 'manual' ? byHand : pickedProject(drafted === undefined ? chosen : drafted, projects)
  const project = projects.find((candidate) => candidate.id === projectId) ?? null
  return (
    <div
      // Its foot goes under the box, which hides its corners.
      className="mx-3.25 -mb-5 flex rounded-t-2xl bg-muted px-1.5 pt-1.5 pb-6.5 dark:bg-input/15"
      data-testid="chat-tray"
    >
      <ProjectPicker
        projectId={projectId}
        onChange={(picked) => useIssueChat.getState().setProject(picked)}
        side="top"
        finalFocus={chatField}
        trigger={
          <Button
            variant="ghost"
            size="sm"
            className="max-w-60 min-w-0 rounded-full font-normal hover:bg-accent aria-expanded:bg-accent dark:hover:bg-accent"
            aria-label={project === null ? 'Project' : `Project: ${project.name}`}
            data-testid="chat-project"
            data-project={project?.id ?? ''}
          />
        }
      >
        <FolderIcon className="text-muted-foreground" />
        <span
          className={cn('truncate', project === null && 'text-muted-foreground')}
          data-user-text=""
        >
          {project === null ? 'Choose project' : project.name}
        </span>
      </ProjectPicker>
    </div>
  )
}

/** The project of `projectId` as the chat goes by it: that one, else the first. */
export function useChatProjectId(projectId: number | null): number | null {
  return useAppStore(
    (state) =>
      (state.projects.find((project) => project.id === projectId) ?? state.projects[0])?.id ?? null,
  )
}

/** What shows a copy in the window, read from Hoot the first time (see `chatMediaUrl`). */
function useChatMediaUrl(media: ChatMedia): string | null | undefined {
  const url = useSyncExternalStore(subscribeChatMedia, () => chatMediaUrl(media.id))
  useEffect(() => {
    loadChatMedia(media)
  }, [media])
  return url
}

/**
 * A folder, a file that is neither a picture nor a video, or one that
 * cannot be shown: its icon and its name.
 */
function FileTile({ media }: { media: ChatMedia }) {
  const folder = media.kind === 'folder'
  const Icon = folder ? FolderIcon : FileIcon
  return (
    <span
      className="flex h-16 max-w-48 items-center gap-2 rounded-lg border bg-muted/50 px-3 text-[13px]"
      data-testid="chat-shot"
      data-kind={folder ? 'folder' : 'file'}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate" data-user-text="">
        {media.name}
      </span>
    </span>
  )
}

/**
 * A picture, or a video's first frame, cut to a square; a click shows it
 * large. A folder, or any other file, is its icon and its name.
 */
export function Shot({ media, className }: { media: ChatMedia; className?: string }) {
  if (media.kind === 'file' || media.kind === 'folder') return <FileTile media={media} />
  return <Picture media={media} className={className} />
}

/** A picture or a video of `Shot`'s, read from Hoot the first time; one that cannot be shown is a file. */
function Picture({ media, className }: { media: ChatMedia; className?: string }) {
  const url = useChatMediaUrl(media)
  if (url === null) return <FileTile media={media} />
  return (
    <button
      type="button"
      className={cn(
        'relative block shrink-0 cursor-default overflow-hidden border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
        className,
      )}
      onClick={(event) => {
        event.stopPropagation()
        useIssueChat.getState().showPreview(media)
      }}
      aria-label={media.name}
      data-testid="chat-shot"
      data-kind={media.kind}
    >
      {url === undefined ? null : media.kind === 'image' ? (
        <img src={url} alt="" draggable={false} className="size-full object-cover" />
      ) : (
        <>
          <video
            src={url}
            muted
            playsInline
            preload="auto"
            // Its first frame, rather than nothing, before it ever plays.
            onLoadedMetadata={(event) => {
              event.currentTarget.currentTime = 0.1
            }}
            className="size-full object-cover"
          />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-6 items-center justify-center rounded-full bg-black/55 text-white">
              <PlayIcon className="size-3 fill-current" />
            </span>
          </span>
        </>
      )}
    </button>
  )
}

/** Something attached to the message being written, with a button that takes it off again. */
export function Attached({ media }: { media: ChatMedia }) {
  return (
    <span className="group/attached relative flex">
      <Shot media={media} className="size-16 rounded-xl" />
      <button
        type="button"
        // The box's field keeps the keyboard.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => useIssueChat.getState().detach(media.id)}
        className="absolute -top-1.5 -right-1.5 flex size-4.5 cursor-default items-center justify-center rounded-full bg-foreground text-background opacity-0 outline-none group-hover/attached:opacity-100 focus-visible:opacity-100"
        aria-label={`Remove ${media.name}`}
        data-testid="chat-detach"
      >
        <XIcon className="size-3" strokeWidth={2.5} />
      </button>
    </span>
  )
}

/** An attachment shown large over the window; a click beside it, or Esc, puts it away. */
export function MediaPreview() {
  const preview = useIssueChat((state) => state.preview)
  const url = useSyncExternalStore(subscribeChatMedia, () =>
    preview === null ? undefined : chatMediaUrl(preview.id),
  )
  useEffect(() => {
    if (preview === null) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      useIssueChat.getState().showPreview(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [preview])
  if (preview === null || url === null || url === undefined) return null
  return (
    <div
      className="fixed inset-0 z-60 flex animate-in items-center justify-center bg-black/70 p-12 duration-150 fade-in-0 [app-region:no-drag]"
      onClick={() => useIssueChat.getState().showPreview(null)}
      data-testid="chat-preview"
    >
      {preview.kind === 'video' ? (
        <video
          src={url}
          controls
          autoPlay
          className="max-h-full max-w-full rounded-xl shadow-2xl outline-none"
          onClick={(event) => event.stopPropagation()}
        />
      ) : (
        <img
          src={url}
          alt=""
          className="max-h-full max-w-full rounded-xl bg-white shadow-2xl"
          onClick={(event) => event.stopPropagation()}
        />
      )}
    </div>
  )
}
