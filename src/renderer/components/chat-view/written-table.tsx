import { ArrowExpand01Icon, Download04Icon } from '@hugeicons/core-free-icons'
import type { ReactNode } from 'react'
import { messages } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { cellsOf, csvOf } from '../../lib/tables'
import { toast } from '../../lib/toast'
import { cn } from '../../lib/utils'
import { CardButton, CopyButton, OVER_IT } from './card'
import { useChatSession } from './chat-session'

/** Has the user save the text of a table where they like. */
async function saveTable(table: Element): Promise<void> {
  const { unnamed, couldNotSave } = messages().chatView.table
  try {
    await api.saveFile(`${unnamed}.csv`, new TextEncoder().encode(csvOf(cellsOf(table))))
  } catch (error) {
    console.error('Could not save a table:', error)
    toast.error(couldNotSave)
  }
}

/** What can be done with a table of Markdown (see `markdownHtml`), wherever it shows. */
export function TableButtons({ table }: { table: Element }) {
  const { chatView } = useMessages()
  return (
    <>
      <CopyButton
        text={table.getAttribute('data-markdown') ?? ''}
        label={chatView.link.copyAsMarkdown}
      />
      <CardButton
        icon={Download04Icon}
        label={chatView.table.downloadCsv}
        onClick={() => void saveTable(table)}
        testId="chat-save-table"
      />
    </>
  )
}

/** A table in what an agent writes, which scrolls sideways where it is wider than that, as `children`. */
export function WrittenTable({ table, children }: { table: Element; children: ReactNode }) {
  const { enlarge } = useMessages().chatView.table
  const { showTable } = useChatSession()
  return (
    <div className="chat-block group/shown flex" data-testid="chat-table">
      <div className="min-w-0 overflow-x-auto">{children}</div>
      {/* Its buttons are beside it, or over the end of its first row where there is no room for them. */}
      <div className="relative min-w-0 flex-1">
        <span className={cn(OVER_IT, 'top-1.5 left-[min(0.5rem,100%-4.5rem)]')}>
          <CardButton
            icon={ArrowExpand01Icon}
            label={enlarge}
            onClick={() => showTable(table.outerHTML)}
            testId="chat-enlarge-table"
          />
          <TableButtons table={table} />
        </span>
      </div>
    </div>
  )
}
