import { FolderXIcon } from '@hugeicons/core-free-icons'
import { useMemo, useState, type ComponentProps, type ComponentType, type ReactNode } from 'react'
import type { IssuePriority, IssueStatus } from '../../../shared/issues'
import {
  optionOfDigit,
  priorityOptions,
  statusOptions,
  type PropertyOption,
} from '../../lib/issue-properties'
import type { IssueProject } from '../../lib/issue-projects'
import { useMessages } from '../../lib/messages'
import { projectOptions, type ProjectChoice } from '../../lib/project-choices'
import { cn } from '../../lib/utils'
import { Icon } from '../icon'
import { ProjectGlyph } from '../project-glyph'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '../ui/combobox'
import { Kbd } from '../ui/kbd'
import { PriorityIcon, StatusIcon } from './issue-icons'
import { useIssueProjects } from './use-issue-projects'

type FinalFocus = ComponentProps<typeof ComboboxContent>['finalFocus']

interface PickerProps<T> {
  value: T
  onChange(value: T): void
  /** The button that opens the picker, rendering this content; without it, it opens at `anchor`. */
  children?: ReactNode
  /** Props of the button that opens the picker. */
  triggerProps?: Omit<ComponentProps<typeof ComboboxTrigger>, 'children'>
  /** What the picker opens next to without a button, such as the row of an issue in a list. */
  anchor?: ComponentProps<typeof ComboboxContent>['anchor']
  open?: boolean
  onOpenChange?(open: boolean): void
  /** Where the keyboard focus goes when the picker closes; by default, back to where it was. */
  finalFocus?: FinalFocus
}

/**
 * A picker of one of an issue's properties, as Linear's: a search field over
 * the values, each with its icon and the digit, if any, that picks it at once.
 */
function PropertyPicker<T>({
  options,
  placeholder,
  OptionIcon,
  label,
  value,
  onChange,
  children,
  triggerProps,
  anchor,
  open,
  onOpenChange,
  finalFocus,
}: PickerProps<T> & {
  options: ReadonlyArray<PropertyOption<T>>
  /** What the search field says while empty, such as "Change status…". */
  placeholder: string
  OptionIcon: ComponentType<{ value: T }>
  /** What the picker is called, for assistive technologies. */
  label: string
}) {
  const t = useMessages()
  const [ownOpen, setOwnOpen] = useState(false)
  const isOpen = open ?? ownOpen
  const setOpen = (next: boolean) => (onOpenChange ?? setOwnOpen)(next)
  const selected = options.find((option) => option.value === value) ?? null

  return (
    <Combobox
      items={options as Array<PropertyOption<T>>}
      value={selected}
      onValueChange={(option: PropertyOption<T> | null) => {
        if (option !== null && option.value !== value) onChange(option.value)
      }}
      open={isOpen}
      onOpenChange={setOpen}
      autoHighlight
    >
      {children !== undefined && <ComboboxTrigger {...triggerProps}>{children}</ComboboxTrigger>}
      <ComboboxContent
        anchor={anchor}
        finalFocus={finalFocus}
        // As wide as the button where that is wider: on its own, it would be a little wider still.
        className="w-56 min-w-(--anchor-width) [app-region:no-drag]"
      >
        <ComboboxInput
          showTrigger={false}
          placeholder={placeholder}
          aria-label={label}
          onKeyDown={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return
            const option = optionOfDigit(options, event.key)
            if (option === null) return
            // A digit picks its value at once: no value has a digit in its name.
            event.preventDefault()
            if (option.value !== value) onChange(option.value)
            setOpen(false)
          }}
        />
        <ComboboxEmpty>{t.common.noMatches}</ComboboxEmpty>
        <ComboboxList>
          {(option: PropertyOption<T>) => (
            <ComboboxItem key={String(option.value)} value={option} data-value={option.value}>
              <OptionIcon value={option.value} />
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.shortcut !== undefined && <Kbd>{option.shortcut}</Kbd>}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export function StatusOptionIcon({ value }: { value: IssueStatus }) {
  return <StatusIcon status={value} />
}

export function PriorityOptionIcon({ value }: { value: IssuePriority }) {
  return <PriorityIcon priority={value} />
}

export function StatusPicker(props: PickerProps<IssueStatus>) {
  const t = useMessages()
  const options = useMemo(() => statusOptions(t), [t])
  return (
    <PropertyPicker
      {...props}
      options={options}
      placeholder={t.issues.changeStatus}
      label={t.issues.status}
      OptionIcon={StatusOptionIcon}
    />
  )
}

export function PriorityPicker(props: PickerProps<IssuePriority>) {
  const t = useMessages()
  const options = useMemo(() => priorityOptions(t), [t])
  return (
    <PropertyPicker
      {...props}
      options={options}
      placeholder={t.issues.setPriorityMenu}
      label={t.issues.priority}
      OptionIcon={PriorityOptionIcon}
    />
  )
}

/** The icon of a project, or of no project. */
export function ProjectOptionIcon({
  value,
  className,
}: {
  value: ProjectChoice
  className?: string
}) {
  const projects = useIssueProjects()
  const look = cn('size-4 shrink-0 text-muted-foreground', className)
  if (value === null) return <Icon icon={FolderXIcon} aria-hidden className={look} />
  const icon = projects.find(({ id }) => id === value)?.icon ?? null
  return <ProjectGlyph icon={icon} className={look} />
}

/**
 * A picker of the project an issue or a scheduled task belongs to: no project, or
 * one of `projects`, in their order, as `projectOptions` offers and names
 * them.
 */
export function ProjectPicker({
  projects,
  withComputers = true,
  withNone = true,
  ...props
}: PickerProps<ProjectChoice> & {
  projects: readonly IssueProject[]
  withComputers?: boolean
  withNone?: boolean
}) {
  const t = useMessages()
  const options = useMemo(
    () => projectOptions(projects, t, { withComputers, withNone }),
    [projects, t, withComputers, withNone],
  )
  return (
    <PropertyPicker
      {...props}
      options={options}
      placeholder={t.issues.setProject}
      label={t.common.project}
      OptionIcon={ProjectOptionIcon}
    />
  )
}
