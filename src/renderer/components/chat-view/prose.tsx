import './prose.css'
import { memo, useLayoutEffect, useRef } from 'react'
import { colorCode } from '../../lib/code-colors'
import { markdownHtml } from '../../lib/markdown-html'
import { cn } from '../../lib/utils'
import { openLink } from '../issues/markdown'

/**
 * Shows `html` in `host`, in place of the blocks `shown` says it has: those
 * before the first that changed stay, with what is selected in them, as all
 * but the last do while an agent writes. Returns the blocks it has then.
 */
function showBlocks(host: HTMLElement, html: string, shown: readonly string[]): string[] {
  const template = document.createElement('template')
  template.innerHTML = html
  const blocks = [...template.content.children]
  const next = blocks.map((block) => block.outerHTML)
  const changed = next.findIndex((block, index) => block !== shown[index])
  const kept = changed === -1 ? next.length : changed
  while (host.children.length > kept) host.lastElementChild!.remove()
  for (const block of blocks.slice(kept)) {
    host.append(block)
    for (const code of block.querySelectorAll<HTMLElement>('code[class^="language-"]')) {
      colorCode(code, code.className.slice('language-'.length).toLowerCase())
    }
  }
  return next
}

/** What an agent writes, in Markdown. Links open in the default browser. */
export const Prose = memo(function Prose({
  text,
  className,
}: {
  text: string
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const shown = useRef<string[]>([])
  useLayoutEffect(() => {
    shown.current = showBlocks(host.current!, markdownHtml(text), shown.current)
  }, [text])
  return (
    <div
      ref={host}
      className={cn('chat-prose', className)}
      onClick={(event) => openLink(event.nativeEvent)}
      // A middle click on a link opens nothing either.
      onAuxClick={(event) => openLink(event.nativeEvent)}
      data-user-text=""
      data-testid="chat-prose"
    />
  )
})
