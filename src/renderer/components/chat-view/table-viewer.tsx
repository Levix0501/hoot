import { useMemo, useState } from 'react'
import { useMessages } from '../../lib/messages'
import { chatField } from '../../store/chat-view-store'
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog'
import type { ChatSession } from './chat-session'
import { elementsOf, Table } from './prose'
import { TableButtons } from './written-table'

function Viewer({ html }: { html: string }) {
  const [table] = useMemo(() => elementsOf(html), [html])
  if (table === undefined) return null
  return (
    <>
      <div className="flex h-11 shrink-0 items-center justify-end pr-11">
        <TableButtons table={table} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-5 pb-5">
        <div className="chat-prose large-table w-max min-w-full" data-user-text="">
          <Table element={table} />
        </div>
      </div>
    </>
  )
}

/** Shows a table of a chat large over the window; what a click in it leads to opens beside the session, in its place. */
export function TableViewer({
  session,
  html,
  onClose,
}: {
  session: ChatSession
  /** The one shown (see `markdownHtml`); `null` while none is. */
  html: string | null
  onClose: () => void
}) {
  const { unnamed } = useMessages().chatView.table
  /** What it showed last, which stays while it fades out. */
  const [last, setLast] = useState(html)
  if (html !== null && html !== last) setLast(html)
  return (
    <Dialog open={html !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex max-h-[calc(100%-6rem)] w-fit max-w-[calc(100%-6rem)] min-w-80 flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(80rem,calc(100%-6rem))]"
        finalFocus={() => chatField(session.id)}
        onClick={({ target }) => {
          if (target instanceof Element && target.closest('[data-file], [data-page]')) onClose()
        }}
        data-testid="chat-table-viewer"
      >
        <DialogTitle className="sr-only">{unnamed}</DialogTitle>
        {last !== null && <Viewer html={last} />}
      </DialogContent>
    </Dialog>
  )
}
