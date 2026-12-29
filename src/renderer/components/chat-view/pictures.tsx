import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { useState, type CSSProperties, type ReactNode } from 'react'
import { toolPictureUrl } from '../../../shared/chat-view-pictures'
import { issueMediaUrl } from '../../../shared/issue-media'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { chatField } from '../../store/chat-view-store'
import { Icon } from '../icon'
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '../ui/dialog'

/**
 * A picture of a conversation, as `children` show it there. A click shows it
 * as large as it is, or as the window has room for, until the next click or
 * Escape, after which what is typed goes into the message again.
 */
function Enlargeable({
  sessionId,
  src,
  alt,
  style,
  children,
}: {
  sessionId: string
  src: string
  alt: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <Dialog>
      <DialogTrigger
        className="max-w-full cursor-zoom-in rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        style={style}
        data-testid="chat-picture"
      >
        {children}
      </DialogTrigger>
      <DialogContent
        className="w-max max-w-none bg-transparent p-0 ring-0 sm:max-w-none"
        showCloseButton={false}
        aria-label={alt}
        finalFocus={() => chatField(sessionId)}
        data-testid="chat-picture-large"
      >
        <DialogClose className="cursor-zoom-out outline-none">
          <img
            src={src}
            alt={alt}
            draggable={false}
            className="max-h-[calc(100dvh-4rem)] max-w-[calc(100vw-4rem)] rounded-xl border"
          />
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}

/** The name of the file at `path`, a path of this computer. */
function fileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
}

/** A picture of a message, from its file, which a click enlarges where a session is given; the file's name once that is gone. */
function Picture({
  path,
  sessionId,
  className,
}: {
  path: string
  sessionId?: string
  className?: string
}) {
  const [gone, setGone] = useState(false)
  if (gone) {
    return (
      <span className="max-w-60 truncate rounded-lg border px-2.5 py-1.5 text-[0.8125rem] text-muted-foreground">
        {fileName(path)}
      </span>
    )
  }
  const src = issueMediaUrl(null, path)
  const picture = (
    <img
      src={src}
      alt={fileName(path)}
      draggable={false}
      className={cn('rounded-lg border', className)}
      onError={() => setGone(true)}
    />
  )
  if (sessionId === undefined) return picture
  return (
    <Enlargeable sessionId={sessionId} src={src} alt={fileName(path)}>
      {picture}
    </Enlargeable>
  )
}

/** The pictures of a message sent. */
export function MessagePictures({
  sessionId,
  paths,
}: {
  sessionId: string
  paths: readonly string[]
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2" data-testid="chat-pictures">
      {paths.map((path) => (
        <Picture key={path} path={path} sessionId={sessionId} className="max-h-60 max-w-full" />
      ))}
    </div>
  )
}

/** How high a picture a tool gave back shows at most, in CSS pixels, and any before its size is known. */
const TOOL_PICTURE_HEIGHT = 160

interface Size {
  width: number
  height: number
}

/**
 * The sizes of the pictures tools gave back, by their addresses, once the
 * window had them, so that a conversation shown again is as high as it was;
 * `null` for one that cannot be had.
 */
const toolPictureSizes = new Map<string, Size | null>()

/** The room a picture takes in the conversation, before it is there as after. */
function roomFor(size: Size | undefined): CSSProperties {
  if (size === undefined) return { width: TOOL_PICTURE_HEIGHT, height: TOOL_PICTURE_HEIGHT }
  const { width, height } = size
  const most = Math.min(width, (TOOL_PICTURE_HEIGHT * width) / height)
  return { width: `min(100%, ${most}px)`, aspectRatio: `${width} / ${height}` }
}

/** How far from sight the pictures tools gave back load, in CSS pixels. */
const NEAR = 1_000

/**
 * Has a lazy picture load once it is so near to being in sight in its
 * conversation. By itself the browser would wait until it is in sight: what
 * clips the card around the conversation also cuts off how far ahead it looks.
 */
function loadNear(picture: HTMLImageElement) {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return
      picture.loading = 'eager'
      observer.disconnect()
    },
    { root: picture.closest('[data-chat-scroller]'), rootMargin: `${NEAR}px` },
  )
  observer.observe(picture)
  return () => observer.disconnect()
}

/**
 * A picture a tool gave back, which the agent is asked for before it comes
 * into sight, so that what is read stays in place as it takes the room it
 * needs; nothing where the agent does not have it.
 */
function ToolPicture({ sessionId, src, alt }: { sessionId: string; src: string; alt: string }) {
  const [size, setSize] = useState(() => toolPictureSizes.get(src))
  const learn = (learned: Size | null) => {
    toolPictureSizes.set(src, learned)
    setSize(learned)
  }
  if (size === null) return null
  return (
    <Enlargeable sessionId={sessionId} src={src} alt={alt} style={roomFor(size)}>
      <img
        ref={loadNear}
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        draggable={false}
        className={cn('size-full rounded-lg border', size === undefined && 'opacity-0')}
        onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
          learn({ width, height })
        }
        onError={() => learn(null)}
      />
    </Enlargeable>
  )
}

/** The `count` pictures a call of a tool gave back. */
export function ToolPictures({
  sessionId,
  call,
  count,
  alt,
}: {
  sessionId: string
  call: string
  count: number
  alt: string
}) {
  return (
    <div
      className="flex flex-wrap gap-2 pt-1 pb-2 pl-6 empty:hidden"
      data-testid="chat-tool-pictures"
    >
      {Array.from({ length: count }, (_, index) => {
        const src = toolPictureUrl({ sessionId, call, index })
        return <ToolPicture key={src} sessionId={sessionId} src={src} alt={alt} />
      })}
    </div>
  )
}

/** The pictures of the message being written, each with a button that takes it out. */
export function DraftPictures({
  paths,
  onChange,
}: {
  paths: readonly string[]
  onChange: (paths: string[]) => void
}) {
  const t = useMessages()
  return (
    <div className="flex w-full flex-wrap gap-2 px-3 pt-3" data-testid="chat-draft-pictures">
      {paths.map((path) => (
        <div key={path} className="group/picture relative">
          <Picture path={path} className="size-14 object-cover" />
          <button
            type="button"
            className="absolute -top-1.5 -right-1.5 flex size-4.5 cursor-pointer items-center justify-center rounded-full bg-foreground text-background opacity-0 outline-none group-hover/picture:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label={t.common.remove}
            onClick={() => onChange(paths.filter((other) => other !== path))}
          >
            <Icon icon={Cancel01Icon} className="size-3" />
          </button>
        </div>
      ))}
    </div>
  )
}
