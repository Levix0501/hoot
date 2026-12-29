import type { AgentTitleParts } from '../../shared/agent-models'
import { cn } from '../lib/utils'

/** What the title of an agent shows, and what to show while its model is not known. */
export interface AgentTitleProps extends AgentTitleParts {
  /** Shown in place of the model while it is not known, such as the agent's name. */
  fallback: string
  className?: string
}

/**
 * An agent's title in a button or a tag: the model in monospace, a quiet dot,
 * and the effort level in muted text. The model gives way when the room is
 * short, so that the effort level stays.
 */
export function AgentTitleInline({ model, effort, fallback, className }: AgentTitleProps) {
  if (model === null) return <span className={cn('truncate', className)}>{fallback}</span>
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <span className="truncate font-mono text-[0.92em]">{model}</span>
      {effort !== null && (
        <>
          <span className="shrink-0 text-muted-foreground/50">·</span>
          <span className="shrink-0 font-mono text-[0.92em] text-muted-foreground">{effort}</span>
        </>
      )}
    </span>
  )
}

/**
 * An agent's title in a menu: the model in a monospace column, narrower where
 * the menu leaves it less room, and the effort level in the column after it,
 * `null` where it takes none or is not known.
 */
export function AgentTitleColumns({ model, effort, fallback, className }: AgentTitleProps) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <span
        className={cn(
          'w-[12.5rem] truncate font-mono text-[0.8125rem]',
          model === null && 'font-sans',
        )}
      >
        {model ?? fallback}
      </span>
      {effort !== null && (
        <span className="shrink-0 font-mono text-[0.8125rem] text-muted-foreground">{effort}</span>
      )}
    </span>
  )
}
