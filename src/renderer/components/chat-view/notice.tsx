import { AlertCircleIcon } from '@hugeicons/core-free-icons'
import type { ChatViewNotice } from '../../../shared/chat-view'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { useArrival } from './arrivals'

const COLORS: Record<ChatViewNotice['level'], string> = {
  warning: TEXT_COLORS.amber,
  error: TEXT_COLORS.destructive,
}

/** Something the agent's tool warns of or says went wrong, in the words and about the colors it has in the terminal. */
export function Notice({ level, text, detail, findItem }: ChatViewNotice & { findItem?: string }) {
  return (
    <p
      ref={useArrival('notice')}
      className="flex gap-1.5 text-[0.8125rem] leading-5"
      data-testid="chat-notice"
      data-level={level}
      data-find-item={findItem}
    >
      <Icon icon={AlertCircleIcon} className={cn('mt-0.75 size-3.5 shrink-0', COLORS[level])} />
      <span
        className="min-w-0 wrap-anywhere whitespace-pre-wrap text-muted-foreground"
        data-user-text=""
      >
        <span className={COLORS[level]}>{text}</span>
        {detail}
      </span>
    </p>
  )
}

/** Notices one under the other. */
export function Notices({ notices }: { notices: readonly ChatViewNotice[] }) {
  return notices.map((notice, index) => <Notice key={index} {...notice} />)
}
