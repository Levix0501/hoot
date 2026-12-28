import { DatabaseIcon, FolderSearchIcon } from '@hugeicons/core-free-icons'
import { fileManagerName } from '../../shared/file-manager'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import { Icon } from './icon'
import { Button } from './ui/button'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from './ui/empty'

/**
 * What the window shows, and all it shows, when Hoot cannot open its
 * database: why, where the file is, and buttons to show it in Finder (File
 * Explorer on Windows) or to quit. Hoot leaves the file as it is.
 */
export function DatabaseErrorPage({ message, path }: { message: string; path: string }) {
  const t = useMessages()
  return (
    <div className="flex h-svh flex-col bg-background text-foreground" data-testid="database-error">
      {/* The window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <Empty className="min-h-0 overflow-y-auto">
        <EmptyHeader className="max-w-lg">
          <EmptyMedia variant="icon">
            <Icon icon={DatabaseIcon} />
          </EmptyMedia>
          <EmptyTitle>{t.databaseError.title}</EmptyTitle>
          <EmptyDescription>{t.databaseError.description}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="max-w-lg gap-3">
          <p
            className="w-full rounded-lg bg-muted px-3 py-2 text-left font-mono text-xs break-words whitespace-pre-wrap select-text"
            role="alert"
            data-user-text=""
            data-testid="database-error-message"
          >
            {message}
          </p>
          <p
            className="w-full text-left font-mono text-xs break-all text-muted-foreground select-text"
            data-path=""
            data-testid="database-error-path"
          >
            {path}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => api.revealDatabase()}
              data-testid="database-error-reveal"
            >
              <Icon icon={FolderSearchIcon} />
              {t.databaseError.showIn(fileManagerName(api.platform))}
            </Button>
            <Button onClick={() => api.quit()} data-testid="database-error-quit">
              {t.databaseError.quit}
            </Button>
          </div>
        </EmptyContent>
      </Empty>
    </div>
  )
}
