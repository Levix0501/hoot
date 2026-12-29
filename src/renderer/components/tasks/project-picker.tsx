import { Combobox as ComboboxPrimitive } from '@base-ui/react'
import { PlusSignIcon, SearchIcon } from '@hugeicons/core-free-icons'
import { useMemo, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react'
import type { ProjectIcon } from '../../../shared/project-icons'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { ProjectGlyph } from '../project-glyph'
import {
  Combobox,
  ComboboxCollection,
  ComboboxContent,
  ComboboxGroup,
  ComboboxItem,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
} from '../ui/combobox'

/** Enter, but not the one that picks a word from an input method's list. */
export const isEnter = (event: KeyboardEvent): boolean =>
  event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229

/** One of this computer's projects in `ProjectPicker`. */
interface ProjectOption {
  value: number
  label: string
  icon: ProjectIcon | null
}

/** The item at the end of `ProjectPicker`, which adds a project, whatever is searched for: it has no name to find. */
const ADD_PROJECT: ProjectOption = { value: -1, label: '', icon: null }

/** What `ProjectPicker` lists: the projects, which scroll, then the item that adds one. */
interface ProjectGroup {
  value: 'projects' | 'add'
  items: ProjectOption[]
}

/** Whether the search of the `ProjectPicker` this is in finds any project. */
const useProjectFound = (): boolean =>
  ComboboxPrimitive.useFilteredItems<ProjectGroup>().some((group) => group.value === 'projects')

/**
 * The search field of `ProjectPicker`. Where it finds no project, Enter adds
 * none, until the arrows go to the item that adds one (`aimed`).
 */
function ProjectSearch({ aimed, onAim }: { aimed: boolean; onAim(): void }) {
  const t = useMessages()
  const found = useProjectFound()
  return (
    <ComboboxPrimitive.Input
      placeholder={t.tasks.searchProjects}
      aria-label={t.sidebar.projects}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') onAim()
        else if (isEnter(event) && !found && !aimed) {
          event.preventDefault()
          event.preventBaseUIHandler()
        }
      }}
      className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
      data-testid="task-project-search"
    />
  )
}

/**
 * The item at the end of `ProjectPicker` that adds a project. Where the
 * search finds no project, it is highlighted on its own, but only looks so
 * once the arrows or the pointer go to it (`aimed`), as only then does Enter
 * pick it.
 */
function AddProjectItem({ aimed, onAim }: { aimed: boolean; onAim(): void }) {
  const t = useMessages()
  const found = useProjectFound()
  return (
    <ComboboxItem
      value={ADD_PROJECT}
      onPointerMove={onAim}
      className={cn(!found && !aimed && 'data-highlighted:bg-transparent')}
      data-testid="task-add-project"
    >
      <Icon icon={PlusSignIcon} className="text-muted-foreground" />
      {t.tasks.addProject}
    </ComboboxItem>
  )
}

/**
 * This computer's projects, to pick a task's from, with a search over their
 * names and, under them, an item that adds one, whatever is searched for.
 * `trigger` opens it, showing `children`.
 */
export function ProjectPicker({
  projectId,
  onChange,
  onAdd,
  trigger,
  children,
}: {
  projectId: number | null
  onChange(projectId: number): void
  onAdd(): void
  trigger: ReactElement
  children: ReactNode
}) {
  const projects = useAppStore((state) => state.projects)
  const { contains } = ComboboxPrimitive.useFilter()
  const [aimed, setAimed] = useState(false)
  const aim = () => setAimed(true)
  const groups = useMemo(
    (): ProjectGroup[] => [
      {
        value: 'projects',
        items: projects.map(({ id, name, icon }) => ({ value: id, label: name, icon })),
      },
      { value: 'add', items: [ADD_PROJECT] },
    ],
    [projects],
  )
  const selected = groups[0]!.items.find((option) => option.value === projectId) ?? null
  return (
    <Combobox
      items={groups}
      value={selected}
      onValueChange={(option: ProjectOption | null) => {
        if (option === ADD_PROJECT) onAdd()
        else if (option !== null && option.value !== projectId) onChange(option.value)
      }}
      filter={(option: ProjectOption, query, toString) =>
        option === ADD_PROJECT || contains(option, query, toString)
      }
      onInputValueChange={() => setAimed(false)}
      autoHighlight
    >
      <ComboboxTrigger render={trigger}>{children}</ComboboxTrigger>
      <ComboboxContent
        // As wide as the button where that is wider: on its own, it would be a little wider still.
        className="flex w-64 min-w-(--anchor-width) flex-col [app-region:no-drag]"
        data-testid="task-project-picker"
      >
        <label className="flex h-9 shrink-0 items-center gap-2 px-2.5 text-sm">
          <Icon icon={SearchIcon} className="size-4 shrink-0 text-muted-foreground" />
          <ProjectSearch aimed={aimed} onAim={aim} />
        </label>
        <ComboboxSeparator className="mx-3 my-0" />
        <ComboboxList className="flex max-h-none min-h-0 flex-col overflow-visible p-0 before:hidden after:hidden">
          {(group: ProjectGroup) =>
            group.value === 'projects' ? (
              <ComboboxGroup key="projects" items={group.items} className="flex min-h-0 flex-col">
                <div className="max-h-63 min-h-0 overflow-y-auto overscroll-contain px-1 fade-y-2/popover before:-mb-1 after:-mt-1">
                  <ComboboxCollection>
                    {(option: ProjectOption) => (
                      <ComboboxItem
                        key={option.value}
                        value={option}
                        data-testid="task-project-option"
                        data-project={option.value}
                      >
                        <ProjectGlyph icon={option.icon} className="text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate" data-user-text="">
                          {option.label}
                        </span>
                      </ComboboxItem>
                    )}
                  </ComboboxCollection>
                </div>
                <ComboboxSeparator className="mx-3 my-0" />
              </ComboboxGroup>
            ) : (
              <ComboboxGroup key="add" items={group.items} className="shrink-0 p-1">
                <AddProjectItem aimed={aimed} onAim={aim} />
              </ComboboxGroup>
            )
          }
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
