import { Copy01Icon, Tick02Icon } from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from 'react'
import { api } from '../../lib/api'
import { useCopied } from '../../lib/copied'
import { useMessages } from '../../lib/messages'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'

/** The frame of a card that stands by itself. */
export const CARD_FRAME = 'overflow-hidden rounded-lg border bg-card shadow-xs/5'

/** The class of what a click opens, which grows to its height, and back, whatever comes into it meanwhile. */
export const UNFOLDS =
  'overflow-clip transition-[height,opacity] duration-320 ease-[cubic-bezier(0.22,1,0.36,1)] [interpolate-size:allow-keywords] [overflow-clip-margin:3px] data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0 motion-reduce:transition-none'

/** How high what is on a card, or in the look into a file, is at most: seven lines of code. */
export const CARD_HEIGHT = 'max-h-36'

/** The same for parts whose heads stay at the top (`PartHead`), with the room that one of these takes. */
export const PARTS_HEIGHT = 'max-h-43.5'

/** The buttons of something, which lie over it while the pointer is on it, in the group `group/shown`. */
export const OVER_IT =
  'absolute flex rounded-md bg-popover opacity-0 shadow-sm ring-1 ring-foreground/10 transition-opacity group-hover/shown:opacity-100 focus-within:opacity-100'

const OnCard = createContext(false)

/** What has what is in it scroll along with it, as a card does. */
export const Scrolls = OnCard.Provider

/** Whether something is in what scrolls along with it, on a card, so that it needs neither a card nor a height of its own. */
export function useOnCard(): boolean {
  return useContext(OnCard)
}

/** How close to its end one gets back to it in a card, in CSS pixels: three lines, as more may come on the way there. */
const NEAR_END = 60

/**
 * What a card has to show, which scrolls where it is higher than a card is to
 * be (`CARD_HEIGHT`). It fades out at both ends. One that is to show its end
 * does, whatever comes, until the user scrolls up in it, and again once they
 * are back there; where it is to do so no more, it goes back to its start.
 */
export function CardScroll({
  showsEnd = false,
  className,
  children,
}: {
  showsEnd?: boolean
  className?: string
  children: ReactNode
}) {
  const view = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const follows = useRef(false)
  const last = useRef(0)
  useLayoutEffect(() => {
    if (!showsEnd) return
    follows.current = true
    const scroller = view.current!
    const toEnd = () => {
      if (!follows.current) return
      scroller.scrollTop = scroller.scrollHeight
      last.current = scroller.scrollTop
    }
    toEnd()
    const resizes = new ResizeObserver(toEnd)
    resizes.observe(content.current!)
    resizes.observe(scroller)
    return () => {
      resizes.disconnect()
      if (follows.current) scroller.scrollTo({ top: 0, behavior: 'smooth' })
      follows.current = false
    }
  }, [showsEnd])
  return (
    <div
      ref={view}
      data-card-scroll=""
      className={cn(
        'overflow-auto scrollbar-pr-3 fade-y-3/card before:left-0 before:h-1.5 after:left-0',
        CARD_HEIGHT,
        // Under lines that are too long, the scrollbar takes most of the room there.
        '[container-type:scroll-state] [@container_scroll-state(scrollable:x)]:after:h-1',
        className,
      )}
      onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
        const left = scrollHeight - scrollTop - clientHeight
        // More may have come since it was at its end: only a way up leaves that.
        if (scrollTop < last.current) follows.current &&= left < 1
        else if (left < NEAR_END) follows.current = showsEnd
        last.current = scrollTop
      }}
      onWheel={({ currentTarget, deltaY }) => {
        // At once, as what comes would take a small way up back.
        if (deltaY < 0 && currentTarget.scrollTop > 0) follows.current = false
      }}
    >
      <div ref={content}>
        <Scrolls value>{children}</Scrolls>
      </div>
    </div>
  )
}

/** A small button of a card, by its icon, with the `keys` that do the same, if any do; one that turns something on is `pressed` while that is. */
export function CardButton({
  icon,
  label,
  note,
  keys,
  pressed,
  disabled,
  side,
  className,
  onClick,
  testId,
}: {
  icon: IconSvgElement
  label: string
  /** What comes of it, where that is good to know before, under the label. */
  note?: string
  keys?: ReactNode
  pressed?: boolean
  disabled?: boolean
  /** Where its tooltip shows, if not over it. */
  side?: 'bottom'
  className?: string
  onClick: () => void
  testId?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost"
            className={cn(
              'text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground',
              className,
            )}
            aria-label={label}
            aria-description={note}
            aria-pressed={pressed}
            disabled={disabled}
            onClick={onClick}
            data-testid={testId}
            data-find-ignore=""
          />
        }
      >
        {/* The tick comes in as what was copied is. */}
        <Icon
          key={String(icon === Tick02Icon)}
          icon={icon}
          className={cn(
            'size-3.25',
            icon === Tick02Icon && 'animate-in fade-in-0 zoom-in-50 motion-reduce:animate-none',
          )}
        />
      </TooltipTrigger>
      <TooltipContent
        side={side}
        className={cn(note !== undefined && 'max-w-80 flex-col items-start gap-0.5 py-1.5')}
      >
        {label}
        {keys}
        {note !== undefined && (
          <span className="text-xs text-balance text-muted-foreground">{note}</span>
        )}
      </TooltipContent>
    </Tooltip>
  )
}

/** A button that copies a text, and says for a moment that it did. */
export function CopyButton({
  text,
  label,
  side,
  className,
}: {
  text: string
  /** What it says where that is not only to copy. */
  label?: string
  side?: 'bottom'
  className?: string
}) {
  const { menu } = useMessages()
  const [copied, markCopied] = useCopied()
  return (
    <CardButton
      icon={copied ? Tick02Icon : Copy01Icon}
      label={label ?? menu.copy}
      side={side}
      className={className}
      onClick={() => {
        api.writeClipboardText(text)
        markCopied()
      }}
      testId="chat-copy"
    />
  )
}

/**
 * What a part of a card is, over it, with its buttons. Where a card has
 * several, each stays at the top while what is under it scrolls by.
 */
export function PartHead({
  label,
  problem,
  stays = false,
  className,
  children,
}: {
  label: ReactNode
  /** What went wrong in it, if anything did. */
  problem?: string
  stays?: boolean
  className?: string
  children?: ReactNode
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-1.5 pt-1.5 pr-2.5 pl-3 text-[0.6875rem] font-medium text-muted-foreground',
        stays &&
          'sticky top-0 z-2 bg-card after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-1.5 after:bg-linear-to-b after:from-card',
        className,
      )}
    >
      <span className="flex h-6 min-w-0 items-center">{label}</span>
      {problem !== undefined && (
        <span className={cn('min-w-0 truncate', TEXT_COLORS.destructive)}>· {problem}</span>
      )}
      <span className="ml-auto flex shrink-0">{children}</span>
    </div>
  )
}
