import { Cancel01Icon } from '@hugeicons/core-free-icons'
import { useState } from 'react'
import { issueMediaUrl } from '../../../shared/issue-media'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'

/** The name of the file at `path`, a path of this computer. */
function fileName(path: string): string {
  return path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
}

/** A picture of a message, from its file; the file's name once that is gone. */
function Picture({ path, className }: { path: string; className?: string }) {
  const [gone, setGone] = useState(false)
  if (gone) {
    return (
      <span className="max-w-60 truncate rounded-lg border px-2.5 py-1.5 text-[13px] text-muted-foreground">
        {fileName(path)}
      </span>
    )
  }
  return (
    <img
      src={issueMediaUrl(null, path)}
      alt={fileName(path)}
      draggable={false}
      className={cn('rounded-lg border', className)}
      onError={() => setGone(true)}
    />
  )
}

/** The pictures of a message sent. */
export function MessagePictures({ paths }: { paths: readonly string[] }) {
  return (
    <div className="flex flex-wrap justify-end gap-2" data-testid="chat-pictures">
      {paths.map((path) => (
        <Picture key={path} path={path} className="max-h-60 max-w-full" />
      ))}
    </div>
  )
}

/** The pictures of the message being written, each with a button that takes it out. */
export function DraftPictures({
  paths,
  onChange,
}: {
  paths: readonly string[]
  onChange: (paths: string[]) => void
}) {
  const t = useMessages()
  return (
    <div className="flex w-full flex-wrap gap-2 px-3 pt-3" data-testid="chat-draft-pictures">
      {paths.map((path) => (
        <div key={path} className="group/picture relative">
          <Picture path={path} className="size-14 object-cover" />
          <button
            type="button"
            className="absolute -top-1.5 -right-1.5 flex size-4.5 cursor-default items-center justify-center rounded-full bg-foreground text-background opacity-0 outline-none group-hover/picture:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label={t.common.remove}
            onClick={() => onChange(paths.filter((other) => other !== path))}
          >
            <Icon icon={Cancel01Icon} className="size-3" />
          </button>
        </div>
      ))}
    </div>
  )
}
