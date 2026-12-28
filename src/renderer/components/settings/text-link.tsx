import { ArrowUpRight01Icon } from '@hugeicons/core-free-icons'
import type { MouseEvent, ReactNode } from 'react'
import { api } from '../../lib/api'
import { Icon } from '../icon'

/** Opens the link in the default browser: the window itself never leaves its page. */
export function openInBrowser(event: MouseEvent<HTMLAnchorElement>): void {
  event.preventDefault()
  api.openExternalLink(event.currentTarget.href)
}

/** A link inside a line of text, to a page that opens in the default browser. */
export function TextLink({
  href,
  children,
  testId,
}: {
  href: string
  children: ReactNode
  testId: string
}) {
  return (
    <a
      href={href}
      onClick={openInBrowser}
      className="inline-flex min-w-0 items-center gap-0.5 rounded-sm text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
      data-testid={testId}
    >
      {children}
      <Icon icon={ArrowUpRight01Icon} className="size-3.5 shrink-0" aria-hidden />
    </a>
  )
}
