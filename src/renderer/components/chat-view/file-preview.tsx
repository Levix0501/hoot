import { PreviewCard } from '@base-ui/react/preview-card'
import { useLayoutEffect, useRef } from 'react'
import type { FilePreview } from '../../../shared/files'
import { pathIn, splitPath } from '../../lib/call-words'
import { filePicture } from '../../lib/chat-pictures'
import { isPictureFile, usePreview, type FilePlace } from '../../lib/file-previews'
import { cn } from '../../lib/utils'
import { FileTypeIcon } from '../file-type-icon'
import { HoverCardContent } from '../ui/hover-card'
import { CARD_HEIGHT } from './card'
import { useChatSession } from './chat-session'
import { languageOf, Lines } from './code'

/** Lines of the file `name`, at the one numbered `line`, which stands out. */
function LinesAt({
  name,
  preview: { text, from },
  line,
}: {
  name: string
  preview: FilePreview
  line: number | null
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const marked = useRef<HTMLDivElement>(null)
  const count = text.split('\n').length
  useLayoutEffect(() => {
    if (marked.current === null) return
    // With what comes before it in the upper third.
    scroller.current!.scrollTop = marked.current.offsetTop - scroller.current!.clientHeight / 3
  }, [])
  return (
    <div
      ref={scroller}
      className={cn(
        'min-h-0 overflow-auto border-t scrollbar-pr-3 fade-y-2/popover before:left-0 after:left-0',
        CARD_HEIGHT,
      )}
    >
      <div className="relative w-max min-w-full">
        <Lines
          numbers={Array.from({ length: count }, (_, index) => String(from + index))}
          text={text}
          language={languageOf(name)}
          behind="bg-popover"
        />
        {line !== null && line >= from && line < from + count && (
          <div
            ref={marked}
            className="pointer-events-none absolute inset-x-0 h-(--chat-code-line-height) bg-foreground/6"
            style={{ top: `calc(var(--chat-code-line-height) * ${line - from})` }}
          />
        )}
      </div>
    </div>
  )
}

/** What there is to see of a file without opening it: what it is called, where it is, and what is in it. */
function Look({ place }: { place: FilePlace }) {
  const { folder } = useChatSession()
  const preview = usePreview(place)
  const { file, line } = place
  const { name, place: where } = splitPath(pathIn(folder, file))
  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-xs" data-user-text="">
        <FileTypeIcon name={name} />
        <span className="font-medium">{name}</span>
        <span className="min-w-0 truncate text-muted-foreground">{where}</span>
      </div>
      {isPictureFile(file) && (
        <div className="flex min-h-0 justify-center border-t bg-muted/50 p-3">
          <img
            src={filePicture(file).src}
            alt=""
            draggable={false}
            className="max-h-30 max-w-full rounded-sm object-contain"
          />
        </div>
      )}
      {preview !== null && preview.text !== '' && (
        <LinesAt key={`${file}:${line}`} name={name} preview={preview} line={line} />
      )}
    </>
  )
}

/** The look into a file that the pointer is on the name of, in a chat. */
export function FilePreviewCard() {
  const { preview } = useChatSession()
  return (
    <PreviewCard.Root
      handle={preview}
      onOpenChange={(isOpen, details) => {
        // While the pointer selects text, it only passes the names in it.
        if (isOpen && document.documentElement.matches(':active')) details.cancel()
      }}
    >
      {({ payload }) => (
        <HoverCardContent
          align="start"
          alignOffset={0}
          sideOffset={6}
          className="flex max-h-(--available-height) w-max max-w-[min(33.75rem,var(--available-width))] min-w-56 flex-col overflow-hidden p-0 text-popover-foreground"
          data-testid="chat-file-preview"
        >
          {payload !== undefined && <Look place={payload} />}
        </HoverCardContent>
      )}
    </PreviewCard.Root>
  )
}
