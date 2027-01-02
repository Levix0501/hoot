import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  Copy01Icon,
  Download04Icon,
  FolderOpenIcon,
  MinusSignIcon,
  PlusSignIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type WheelEvent,
} from 'react'
import { fileManagerName } from '../../../shared/file-manager'
import { api } from '../../lib/api'
import { pictureAt, type ChatPicture } from '../../lib/chat-pictures'
import { useCopied } from '../../lib/copied'
import { useMessages } from '../../lib/messages'
import { copyPicture, savePicture } from '../../lib/picture-actions'
import {
  fittingScale,
  inRoom,
  LARGEST_SCALE,
  nextScale,
  scaledAt,
  type PictureView,
  type Point,
  type Size,
} from '../../lib/picture-view'
import { cn } from '../../lib/utils'
import { chatField } from '../../store/chat-view-store'
import { learnPictureSize, usePictureSizes } from '../../store/picture-sizes'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '../ui/context-menu'
import { Dialog, DialogPortal } from '../ui/dialog'
import { Separator } from '../ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import type { ChatSession } from './chat-session'
import { PictureItems } from './picture-items'

const MIDDLE: Point = { x: 0, y: 0 }

/** How far a pinch zooms, and the wheel with ⌘, for each pixel it scrolls. */
const PINCH = 0.01

/** From which scale on the pixels of a picture show as they are. */
const PIXELS_FROM = 3

/** A button of the bar under a picture shown large: its icon, or what it says itself. */
function Tool({
  icon,
  label,
  disabled = false,
  onClick,
  children,
}: {
  icon?: IconSvgElement
  label: string
  disabled?: boolean
  onClick: () => void
  children?: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size={icon === undefined ? 'sm' : 'icon-sm'}
            variant="ghost"
            aria-label={icon === undefined ? undefined : label}
            // It keeps the keyboard, and its tooltip, where there is no more to go.
            aria-disabled={disabled}
            className={cn(
              'text-muted-foreground aria-disabled:cursor-default aria-disabled:hover:bg-transparent aria-disabled:hover:text-muted-foreground',
              icon === undefined
                ? 'min-w-12 px-1 text-xs tabular-nums'
                : 'aria-disabled:opacity-40',
            )}
            onClick={disabled ? undefined : onClick}
          />
        }
      >
        {icon === undefined ? children : <Icon icon={icon} className="size-4" />}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function Divider() {
  return <Separator orientation="vertical" className="mx-1 my-1.5" />
}

/** The pictures of a chat, the one at `src` of them shown large over the window. */
function Viewer({
  session,
  pictures,
  src,
  onShow,
  onClose,
}: {
  session: ChatSession
  pictures: readonly ChatPicture[]
  src: string
  onShow: (src: string) => void
  onClose: () => void
}) {
  const t = useMessages()
  const words = t.chatView.picture
  const sizes = usePictureSizes()
  const popup = useRef<HTMLDivElement>(null)
  const [copied, markCopied] = useCopied()

  const known = pictures.some((each) => each.src === src) ? pictures : [pictureAt(src)]
  /** Those that can be had, and the one shown. */
  const there = known.filter((each) => each.src === src || sizes[each.src] !== null)
  const at = there.findIndex((each) => each.src === src)
  const picture = there[at]!
  const show = (step: number) => {
    const next = there[at + step]
    if (next !== undefined) onShow(next.src)
  }

  const [room, setRoom] = useState<Size | null>(null)
  const space = useRef<HTMLDivElement>(null)
  const measure = useCallback((element: HTMLDivElement) => {
    space.current = element
    const update = () => setRoom({ width: element.clientWidth, height: element.clientHeight })
    // At once, too: by the observer alone, the first frame would show the picture as large as it is.
    update()
    const resizes = new ResizeObserver(update)
    resizes.observe(element)
    return () => resizes.disconnect()
  }, [])

  /** Where the user zoomed the picture to, and whether it glides there; `null` for whole, as it is at first. */
  const [moved, setMoved] = useState<{ src: string; view: PictureView; glides: boolean } | null>(
    null,
  )
  const size = sizes[src] ?? null
  const fitting = size === null || room === null ? null : fittingScale(size, room)
  const own = moved?.src === src ? moved : null
  const view =
    size === null || room === null || own === null
      ? { ...MIDDLE, scale: fitting ?? 1 }
      : inRoom(own.view, size, room)
  const isWhole = fitting === null || view.scale <= fitting * 1.001

  const move = (next: PictureView, glides: boolean) => setMoved({ src, view: next, glides })
  const zoomTo = (scale: number, point: Point, glides: boolean) => {
    if (size !== null && room !== null) move(scaledAt(view, scale, point, size, room), glides)
  }
  const step = (larger: boolean) => {
    if (fitting !== null) zoomTo(nextScale(view.scale, larger, fitting), MIDDLE, true)
  }
  /** Shows it as large as it is, or whole again; one that is whole that large, twice as large. */
  const toggle = (point: Point) =>
    zoomTo(!isWhole ? 0 : fitting === null || fitting >= 1 ? 2 : 1, point, true)

  const pointOf = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const { left, top, width, height } = space.current!.getBoundingClientRect()
    return { x: clientX - left - width / 2, y: clientY - top - height / 2 }
  }

  const onWheel = (event: WheelEvent) => {
    const { deltaX, deltaY, ctrlKey, metaKey } = event
    // A pinch comes as the wheel with Ctrl held.
    if (ctrlKey || metaKey) {
      zoomTo(view.scale * Math.exp(-deltaY * PINCH), pointOf(event), false)
    } else if (!isWhole) {
      move({ ...view, x: view.x - deltaX, y: view.y - deltaY }, false)
    }
  }

  /** Where the pointer was as it began to move the picture, or came to since. */
  const held = useRef<Point>(null)
  const onPointerDown = (event: PointerEvent<HTMLImageElement>) => {
    if (event.button !== 0 || isWhole) return
    event.currentTarget.setPointerCapture(event.pointerId)
    held.current = pointOf(event)
  }
  const onPointerMove = (event: PointerEvent) => {
    if (held.current === null) return
    const now = pointOf(event)
    const { x, y } = held.current
    move({ ...view, x: view.x + now.x - x, y: view.y + now.y - y }, false)
    held.current = now
  }
  const onPointerUp = () => {
    held.current = null
  }

  const copy = () => void copyPicture(picture).then((done) => done && markCopied())

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return
    if (event.key === 'ArrowLeft') show(-1)
    else if (event.key === 'ArrowRight') show(1)
    else if (event.key === '+' || event.key === '=') step(true)
    else if (event.key === '-') step(false)
    else if (event.key === '0') zoomTo(0, MIDDLE, true)
    else return
    event.preventDefault()
  }

  const stage = (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- Escape closes it too.
    <div
      className="absolute inset-0 overflow-hidden"
      onClick={({ target, currentTarget }) => {
        if (target === currentTarget || target === space.current) onClose()
      }}
      onWheel={onWheel}
      data-testid="chat-picture-stage"
    >
      <div ref={measure} className="absolute inset-x-12 top-12 bottom-20">
        {size === null && sizes[src] === null ? (
          <p className="absolute inset-0 m-auto h-fit text-center text-sm text-muted-foreground">
            {t.files.imageUnavailable}
          </p>
        ) : (
          <img
            key={src}
            src={src}
            alt={picture.name}
            draggable={false}
            className={cn(
              'absolute top-1/2 left-1/2 max-w-none rounded-lg shadow-lg ring-1 ring-foreground/10',
              // No `duration-*` for the fade: each new size and place would take that long, too.
              size === null ? 'opacity-0' : 'animate-in fade-in-0',
              own?.glides &&
                'transition-[width,height,translate] duration-200 ease-out motion-reduce:transition-none',
              !isWhole && 'cursor-grab active:cursor-grabbing',
              // SVG diagrams stay sharp zoomed in, as vector images.
              view.scale >= PIXELS_FROM &&
                !src.startsWith('blob:') &&
                '[image-rendering:pixelated]',
            )}
            style={{
              ...(size !== null && {
                width: size.width * view.scale,
                height: size.height * view.scale,
              }),
              translate: `calc(-50% + ${view.x}px) calc(-50% + ${view.y}px)`,
            }}
            onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) =>
              learnPictureSize(src, { width, height })
            }
            onError={() => learnPictureSize(src, null)}
            onDoubleClick={(event) => toggle(pointOf(event))}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            data-testid="chat-picture-large"
          />
        )}
      </div>
    </div>
  )

  return (
    <DialogPrimitive.Popup
      ref={popup}
      className="fixed inset-0 isolate z-50 bg-background/90 duration-150 outline-none [app-region:no-drag] supports-backdrop-filter:backdrop-blur-sm data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
      initialFocus={popup}
      finalFocus={() => chatField(session.id)}
      aria-label={picture.name}
      onKeyDown={onKeyDown}
      onCopy={(event) => {
        event.preventDefault()
        copy()
      }}
      data-testid="chat-picture-viewer"
    >
      <ContextMenu>
        <ContextMenuTrigger
          render={stage}
          onContextMenu={(event) => {
            if (!(event.target instanceof HTMLImageElement)) event.preventBaseUIHandler()
          }}
        />
        <ContextMenuContent className="w-auto" data-testid="chat-menu">
          <PictureItems session={session} picture={picture} />
        </ContextMenuContent>
      </ContextMenu>
      <div
        className="absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10"
        data-testid="chat-picture-bar"
      >
        {there.length > 1 && (
          <>
            <Tool
              icon={ArrowLeft01Icon}
              label={words.previous}
              disabled={at === 0}
              onClick={() => show(-1)}
            />
            <span className="min-w-10 text-center text-xs text-muted-foreground tabular-nums">
              {at + 1} / {there.length}
            </span>
            <Tool
              icon={ArrowRight01Icon}
              label={words.next}
              disabled={at === there.length - 1}
              onClick={() => show(1)}
            />
            <Divider />
          </>
        )}
        <Tool
          icon={MinusSignIcon}
          label={words.zoomOut}
          disabled={isWhole}
          onClick={() => step(false)}
        />
        <Tool
          label={isWhole ? words.actualSize : words.fit}
          disabled={isWhole && view.scale >= 1}
          onClick={() => toggle(MIDDLE)}
        >
          {Math.round(view.scale * 100)}%
        </Tool>
        <Tool
          icon={PlusSignIcon}
          label={words.zoomIn}
          disabled={view.scale >= LARGEST_SCALE}
          onClick={() => step(true)}
        />
        <Divider />
        <Tool icon={copied ? Tick02Icon : Copy01Icon} label={words.copy} onClick={copy} />
        <Tool
          icon={Download04Icon}
          label={words.saveAs}
          onClick={() => void savePicture(picture)}
        />
        {picture.path !== null && (
          <Tool
            icon={FolderOpenIcon}
            label={t.common.revealIn(fileManagerName(api.platform))}
            onClick={() => api.revealNamedFile(picture.path!)}
          />
        )}
        <Divider />
        <Tool icon={Cancel01Icon} label={t.common.close} onClick={onClose} />
      </div>
    </DialogPrimitive.Popup>
  )
}

/**
 * Shows a picture of a chat large over the window, whole at first: it can be
 * zoomed, moved, copied and saved, and the arrow keys go to the others of the
 * chat. A click beside it closes it, as Escape does, after which what is typed
 * goes into the message again.
 */
export function PictureViewer({
  session,
  pictures,
  src,
  onShow,
}: {
  session: ChatSession
  pictures: readonly ChatPicture[]
  /** The address of the one shown; `null` while none is. */
  src: string | null
  onShow: (src: string | null) => void
}) {
  /** What it showed last, which stays while it fades out. */
  const [last, setLast] = useState({ pictures, src })
  if (src !== null && (src !== last.src || pictures !== last.pictures)) setLast({ pictures, src })
  return (
    <Dialog open={src !== null} onOpenChange={(open) => !open && onShow(null)}>
      <DialogPortal>
        {last.src !== null && (
          <Viewer
            session={session}
            pictures={last.pictures}
            src={last.src}
            onShow={onShow}
            onClose={() => onShow(null)}
          />
        )}
      </DialogPortal>
    </Dialog>
  )
}
