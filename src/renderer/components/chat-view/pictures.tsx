import { Cancel01Icon, Copy01Icon, MessageAdd01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import { useState, type CSSProperties } from 'react'
import type { ToolCall } from '../../../shared/chat-view'
import { filePicture, toolPictures, type ChatPicture } from '../../lib/chat-pictures'
import { useCopied } from '../../lib/copied'
import { useMessages } from '../../lib/messages'
import { copyPicture } from '../../lib/picture-actions'
import type { Size } from '../../lib/picture-view'
import { cn } from '../../lib/utils'
import { addChatPicture } from '../../store/chat-view-store'
import { learnPictureSize, usePictureSizes } from '../../store/picture-sizes'
import { Icon } from '../icon'
import { Arrivals, Arriving } from './arrivals'
import { CardButton, OVER_IT, useOnCard } from './card'
import { useChatSession } from './chat-session'

/**
 * How high a picture shows at most in the conversation, in CSS pixels, and
 * any before its size is known: several of a message's are smaller than one
 * alone. All of one on a card is in sight at once.
 */
const HEIGHTS = { prose: 320, message: { one: 176, several: 112 }, card: 120 }

/** How large a picture has to show at least to have buttons on it. */
const FOR_BUTTONS: Size = { width: 80, height: 40 }

/** How far from sight the pictures of a conversation load, in CSS pixels. */
const NEAR = 1_000

/** The size a picture of `size` shows in, where there is room for it. */
function shownSize({ width, height }: Size, highest: number): Size {
  const scale = Math.min(1, highest / height)
  return { width: width * scale, height: height * scale }
}

/** The room a picture takes in the conversation, before it is there as after. */
function roomFor(size: Size | undefined, highest: number): CSSProperties {
  if (size === undefined) return { width: highest, height: highest }
  const { width } = shownSize(size, highest)
  return { width: `min(100%, ${width}px)`, aspectRatio: `${size.width} / ${size.height}` }
}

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

/** What a picture of the conversation shows, once it is there; its size is known then, also to those that show it again. */
function Loaded({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const isThere = usePictureSizes((sizes) => sizes[src] !== undefined)
  return (
    <img
      ref={loadNear}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn('size-full', !isThere && 'opacity-0', className)}
      onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
        learnPictureSize(src, { width, height })
      }
      onError={() => learnPictureSize(src, null)}
    />
  )
}

/** What can be done with a picture, on it, while the pointer is on it. */
function PictureButtons({ picture }: { picture: ChatPicture }) {
  const { addToMessage, copy } = useMessages().chatView.picture
  const session = useChatSession()
  const [copied, markCopied] = useCopied()
  return (
    <span className={cn(OVER_IT, 'top-1.5 right-1.5')}>
      {session.writes && (
        <CardButton
          icon={MessageAdd01Icon}
          label={addToMessage}
          onClick={() => void addChatPicture(session.id, picture)}
          testId="chat-add-picture"
        />
      )}
      <CardButton
        icon={copied ? Tick02Icon : Copy01Icon}
        label={copy}
        onClick={() => void copyPicture(picture).then((done) => done && markCopied())}
        testId="chat-copy-picture"
      />
    </span>
  )
}

/**
 * A picture in the conversation, which takes the room it needs before it is
 * in sight, so that what is read stays in place. A click shows it large, and
 * it can be dragged into the message (see `ChatView`). Nothing where it
 * cannot be had.
 */
function Picture({
  picture,
  highest,
  says = '',
  className,
}: {
  picture: ChatPicture
  highest: number
  /** What is said of it, under it. */
  says?: string
  /** Of what frames it. */
  className?: string
}) {
  const { src, name } = picture
  const size = usePictureSizes((sizes) => sizes[src])
  if (size === null) return null
  const { width, height } = size === undefined ? { width: 0, height: 0 } : shownSize(size, highest)
  const room = roomFor(size, highest)
  const shown = (
    <div className="group/shown relative inline-block max-w-full align-middle" style={room}>
      <button
        type="button"
        draggable
        className={cn(
          'block size-full cursor-zoom-in overflow-hidden rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
          className,
        )}
        data-picture={src}
        data-testid="chat-picture"
      >
        <Loaded src={src} alt={name} />
      </button>
      {width >= FOR_BUTTONS.width && height >= FOR_BUTTONS.height && (
        <PictureButtons picture={picture} />
      )}
    </div>
  )
  if (says === '') return shown
  return (
    <figure
      className="inline-block max-w-full min-w-[min(100%,12rem)] align-middle"
      style={{ width: room.width }}
    >
      {shown}
      <figcaption className="mt-1.5 text-xs/4.5 text-muted-foreground">{says}</figcaption>
    </figure>
  )
}

/** The name of a file that is gone, in place of the picture in it. */
function Gone({ name }: { name: string }) {
  return (
    <span className="inline-block max-w-60 truncate rounded-lg border px-2.5 py-1.5 text-[0.8125rem] text-muted-foreground">
      {name}
    </span>
  )
}

/** The picture in a file that an agent shows in what it writes, over what it says of it; that, or its name, where it cannot be had. */
export function WrittenPicture({ file, says }: { file: string; says: string }) {
  const onCard = useOnCard()
  const picture = filePicture(file)
  const isGone = usePictureSizes((sizes) => sizes[picture.src] === null)
  if (isGone) return <Gone name={says === '' ? picture.name : says} />
  return <Picture picture={picture} highest={onCard ? HEIGHTS.card : HEIGHTS.prose} says={says} />
}

/** The pictures of a message sent; the name of each whose file is gone. */
export function MessagePictures({
  paths,
  className,
}: {
  paths: readonly string[]
  className?: string
}) {
  const sizes = usePictureSizes()
  const { one, several } = HEIGHTS.message
  return (
    <div className={cn('flex flex-wrap justify-end gap-2', className)} data-testid="chat-pictures">
      {paths
        .map(filePicture)
        .map((picture) =>
          sizes[picture.src] === null ? (
            <Gone key={picture.src} name={picture.name} />
          ) : (
            <Picture
              key={picture.src}
              picture={picture}
              highest={paths.length === 1 ? one : several}
              className="rounded-xl"
            />
          ),
        )}
    </div>
  )
}

/** The pictures a call gave back, on its card; what is said where none of them can be had. */
export function CallPictures({ call }: { call: ToolCall }) {
  const { imageUnavailable } = useMessages().files
  const { id } = useChatSession()
  const pictures = toolPictures(id, [call])
  const isGone = usePictureSizes((sizes) => pictures.every(({ src }) => sizes[src] === null))
  return (
    <div className="flex flex-wrap gap-2 px-3 not-first:pt-2.5" data-testid="chat-tool-pictures">
      {isGone && <p className="text-xs/5 text-muted-foreground">{imageUnavailable}</p>}
      {pictures.map((picture) => (
        <Picture key={picture.src} picture={picture} highest={HEIGHTS.card} />
      ))}
    </div>
  )
}

/** How many small pictures a line has at most. */
const MOST_THUMBS = 3

/**
 * The last pictures that calls gave back, small, at the end of the line that
 * tells of these, and how many there are besides. A click on one shows it
 * large, and leaves the line as it is. The keyboard finds them on the cards.
 */
export function Thumbs({ calls, className }: { calls: readonly ToolCall[]; className?: string }) {
  const { id } = useChatSession()
  const sizes = usePictureSizes()
  const pictures = toolPictures(id, calls).filter(({ src }) => sizes[src] !== null)
  const more = pictures.length - MOST_THUMBS
  return (
    <Arrivals>
      {pictures.length > 0 && (
        <span
          className={cn('flex shrink-0 items-center gap-1', className)}
          aria-hidden
          data-testid="chat-thumbs"
        >
          {pictures.slice(-MOST_THUMBS).map(({ src }) => (
            <Arriving
              key={src}
              name={src}
              draggable
              className="h-6.5 w-9.5 cursor-zoom-in overflow-hidden rounded-sm border bg-muted"
              data-picture={src}
            >
              <Loaded src={src} alt="" className="object-cover object-top" />
            </Arriving>
          ))}
          {more > 0 && <span className="text-xs text-muted-foreground tabular-nums">+{more}</span>}
        </span>
      )}
    </Arrivals>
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
          <DraftPicture path={path} />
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

/** A picture of the message being written, or the name of its file once that is gone. */
function DraftPicture({ path }: { path: string }) {
  const { src, name } = filePicture(path)
  const [gone, setGone] = useState(false)
  if (gone) return <Gone name={name} />
  return (
    <img
      src={src}
      alt={name}
      draggable={false}
      className="size-14 rounded-lg border object-cover"
      // So that it has its room at once in the conversation, as it is sent.
      onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
        learnPictureSize(src, { width, height })
      }
      onError={() => setGone(true)}
    />
  )
}
