import {
  ChevronDownIcon,
  FileIcon,
  FolderIcon,
  FolderPlusIcon,
  PaperclipIcon,
  PlayIcon,
  XIcon,
} from 'lucide-react'
import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import type { ChatMedia } from '../../../shared/issue-chat'
import { agentName } from '../../../shared/providers'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import {
  chatMediaUrl,
  loadChatMedia,
  subscribeChatMedia,
  useIssueChat,
  type QueuedAgent,
} from '../../store/issue-chat-store'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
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
        'rounded-[25px] bg-background shadow-[0_0_0_1px_var(--border),0_2px_8px_0_#0000000a,0_4px_80px_8px_#00000006] [corner-shape:superellipse(1.5)] dark:bg-input/30 dark:shadow-[inset_0_0_0_1px_var(--border)]',
        dragging &&
          'bg-ring/8 outline-2 -outline-offset-2 outline-ring/60 outline-dashed dark:bg-ring/8',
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

/** The paperclip, which picks files to attach; the keyboard stays where it was. */
export function AttachButton() {
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0 rounded-full text-muted-foreground"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => picker.current?.click()}
        aria-label="Attach"
        data-testid="chat-attach"
      >
        <PaperclipIcon />
      </Button>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          void useIssueChat.getState().attach(Array.from(event.target.files ?? []))
          event.target.value = ''
          focusChat()
        }}
        data-testid="chat-picker"
      />
    </>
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

/**
 * The project something is about, picked among this computer's projects;
 * a new one is added from the menu. Without any, a press adds one.
 */
export function ProjectChip({
  projectId,
  onChange,
  variant,
  finalFocus,
  testId,
}: {
  projectId: number | null
  onChange(projectId: number): void
  /** In the chat's box it is quiet; on a card it is one of the issue's properties. */
  variant: 'box' | 'card'
  finalFocus?: RefObject<HTMLElement | null>
  testId: string
}) {
  const projects = useAppStore((state) => state.projects)
  const addProject = useAppStore((state) => state.addProject)
  const project = projects.find((candidate) => candidate.id === projectId) ?? null
  const look =
    variant === 'box'
      ? ({ variant: 'ghost', size: 'sm' } as const)
      : ({ variant: 'outline', size: 'xs' } as const)
  const button = {
    ...look,
    className: cn(
      'min-w-0 shrink rounded-full',
      variant === 'box' ? 'font-normal text-muted-foreground' : 'px-2.5',
    ),
    'aria-label': project === null ? 'Project' : `Project: ${project.name}`,
    'data-testid': testId,
    'data-project': project?.id ?? '',
  }
  const inside = (
    <>
      <FolderIcon
        className={cn('shrink-0', variant === 'card' && 'size-3.5 text-muted-foreground')}
      />
      <span className="truncate" data-user-text="">
        {project === null ? 'Project' : project.name}
      </span>
      {variant === 'box' && <ChevronDownIcon className="shrink-0 opacity-60" />}
    </>
  )
  if (projects.length === 0) {
    return (
      <Button
        {...button}
        // The box's field keeps the keyboard.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => void addProject()}
      >
        {inside}
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button {...button} />}>{inside}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-auto max-w-80 min-w-52"
        finalFocus={finalFocus}
      >
        <DropdownMenuRadioGroup
          value={project?.id ?? null}
          onValueChange={(value) => {
            if (typeof value === 'number' && value !== project?.id) onChange(value)
          }}
        >
          {projects.map((candidate) => (
            <DropdownMenuRadioItem
              key={candidate.id}
              value={candidate.id}
              closeOnClick
              data-testid="chat-project-option"
              data-project={candidate.id}
            >
              <FolderIcon className="text-muted-foreground" />
              <span className="truncate" data-user-text="">
                {candidate.name}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void addProject()} data-testid="chat-add-project">
          <FolderPlusIcon className="text-muted-foreground" />
          Add Project…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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

/** A file that is neither a picture nor a video, or one that cannot be shown: its icon and its name. */
function FileTile({ media }: { media: ChatMedia }) {
  return (
    <span
      className="flex h-16 max-w-48 items-center gap-2 rounded-lg border bg-muted/50 px-3 text-[13px]"
      data-testid="chat-shot"
      data-kind="file"
    >
      <FileIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate" data-user-text="">
        {media.name}
      </span>
    </span>
  )
}

/**
 * A picture, or a video's first frame, cut to a square; a click shows it
 * large. Any other file is its icon and its name.
 */
export function Shot({ media, className }: { media: ChatMedia; className?: string }) {
  const url = useChatMediaUrl(media)
  if (media.kind === 'file' || url === null) return <FileTile media={media} />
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
