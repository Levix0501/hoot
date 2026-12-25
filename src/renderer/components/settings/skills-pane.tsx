import { cn } from 'cn'
import { EllipsisIcon, FolderOpenIcon, GlobeIcon, Trash2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { fileManagerName } from '../../../shared/file-manager'
import type { SkillPlace } from '../../../shared/skills'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { projectHue } from '../../lib/project-badge'
import { focusAfterOverlay } from '../../store/app-store'
import { ProjectBadge } from '../project-badge'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

/**
 * The right side of the Skills page: `top` in its part of the window's top
 * row, which drags the window, what scrolls below it, and `bottom`, which
 * stays below that. They are in one column, whose right end in the top row
 * is level with the window's own buttons, and stays clear of them where
 * these are in the window.
 */
export function SkillsPane({
  top,
  bottom,
  testId,
  children,
}: {
  top?: ReactNode
  bottom?: ReactNode
  testId: string
  children?: ReactNode
}) {
  return (
    <div className="@container/pane flex min-w-0 flex-1 flex-col" data-testid={testId}>
      <div className="h-11.5 shrink-0 pb-1.5 [app-region:drag]">
        <div className="mx-auto flex h-full max-w-3xl items-center gap-1.5 pr-[max(var(--side),calc(var(--window-controls-width)+--spacing(2)-max(0px,(100cqw-48rem)/2)))] pl-(--side) [--side:--spacing(4)] @md/pane:[--side:--spacing(7)] [&>:is(button,div)]:[app-region:no-drag]">
          {top}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            'mx-auto max-w-3xl px-4 pt-1 @md/pane:px-7',
            bottom === undefined ? 'pb-16' : 'pb-4',
          )}
        >
          {children}
        </div>
      </div>
      {bottom !== undefined && (
        <div className="shrink-0 border-t">
          <div className="mx-auto max-w-3xl px-4 py-3 @md/pane:px-7">{bottom}</div>
        </div>
      )}
    </div>
  )
}

/**
 * What there is to say about a skill, or about those to install: the names of
 * it in one column or, in a narrow window, each above what it is of.
 */
export function SkillFields({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(4.5rem,auto)_minmax(0,1fr)] gap-y-1 @max-xs/pane:grid-cols-1',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** One thing of `SkillFields`, by its name. */
export function SkillField({
  label,
  testId,
  children,
}: {
  label: string
  testId?: string
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="col-span-full grid grid-cols-subgrid text-sm"
      data-testid={testId}
    >
      <span aria-hidden className="flex h-7 items-center pr-4 text-muted-foreground">
        {label}
      </span>
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2">{children}</div>
    </div>
  )
}

/** The name of a skill, in the top row of what it says. */
export function SkillTitle({ children }: { children: string }) {
  return <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{children}</h2>
}

/** What else can be done with a skill: showing its folder, where it has one of its own, and removing it. */
export function SkillMenu({
  name,
  onReveal,
  onRemove,
  disabled = false,
}: {
  name: string
  onReveal?: () => void
  onRemove: () => void
  disabled?: boolean
}) {
  const t = useMessages()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t.common.moreActions(name)}
            className="-mr-1.5 text-muted-foreground"
          />
        }
        data-testid="skill-menu"
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        // Its top lies over the window's top row, which would take the pointer there.
        className="w-auto min-w-40 [app-region:no-drag]"
        finalFocus={focusAfterOverlay}
      >
        {onReveal && (
          <>
            <DropdownMenuItem onClick={onReveal} data-testid="skill-reveal">
              <FolderOpenIcon />
              {t.common.revealIn(fileManagerName(api.platform))}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem
          variant="destructive"
          disabled={disabled}
          onClick={onRemove}
          data-testid="skill-remove"
        >
          <Trash2Icon />
          {t.common.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Where skills are: the badge of a project, as the sidebar has it, or a globe for every project. */
export function PlaceMark({ place }: { place: SkillPlace }) {
  if (place.project !== null) {
    return (
      <ProjectBadge
        name={place.project.name}
        hue={projectHue(place.project.id)}
        className="size-4 rounded-[28%] text-[8px]"
      />
    )
  }
  return (
    <span
      aria-hidden
      className="grid size-4 shrink-0 place-items-center rounded-[28%] bg-foreground/[0.07] text-foreground"
    >
      <GlobeIcon className="size-2.5" />
    </span>
  )
}

/** The name of a place, with the folder in the project, cut off where there is too little room. */
export function PlaceName({ place, className }: { place: SkillPlace; className?: string }) {
  const t = useMessages()
  return (
    <span className="min-w-0 truncate">
      <span className={className}>{place.project?.name ?? t.settings.skills.global}</span>
      {place.folder !== '' && <span className="ml-1 text-muted-foreground"> {place.folder}</span>}
    </span>
  )
}
