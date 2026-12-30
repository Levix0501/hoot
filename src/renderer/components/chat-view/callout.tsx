import {
  Alert02Icon,
  AlertSquareIcon,
  Idea01Icon,
  InformationCircleIcon,
  OctagonAlertIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode } from 'react'
import type { CalloutKind } from '../../lib/markdown-html'
import { useMessages } from '../../lib/messages'
import { TEXT_COLORS } from '../../lib/text-colors'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'

const LOOKS: Record<CalloutKind, { icon: IconSvgElement; color: string }> = {
  note: { icon: InformationCircleIcon, color: TEXT_COLORS.blue },
  tip: { icon: Idea01Icon, color: TEXT_COLORS.emerald },
  important: { icon: AlertSquareIcon, color: TEXT_COLORS.violet },
  warning: { icon: Alert02Icon, color: TEXT_COLORS.amber },
  caution: { icon: OctagonAlertIcon, color: TEXT_COLORS.destructive },
}

/** A quote that stands out from the text, as what it says it is. */
export function Callout({ kind, children }: { kind: CalloutKind; children: ReactNode }) {
  const { callouts } = useMessages().chatView
  const { icon, color } = LOOKS[kind]
  return (
    <div className="chat-block relative pl-3.5" role="note" data-callout={kind}>
      <span className={cn('absolute inset-y-0 left-0 w-0.5 rounded-full bg-current/60', color)} />
      <div
        className={cn('flex items-center gap-1.5 text-[0.8125rem]/5 font-medium not-italic', color)}
      >
        <Icon icon={icon} className="size-3.75" />
        {callouts[kind]}
      </div>
      <div className="chat-quoted mt-1">{children}</div>
    </div>
  )
}
