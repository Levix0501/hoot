import { useId, useRef, useState, type ComponentProps } from 'react'
import type { ProjectIcon } from '../../shared/project-icons'
import { useMessages } from '../lib/messages'
import { ProjectGlyph } from './project-glyph'
import { ProjectIconPicker } from './project-icon-picker'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from './ui/input-group'
import { Label } from './ui/label'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'

/**
 * The field of a project's name, and before the name, the icon the project
 * shows by: a button that opens what picks another (see
 * `ProjectIconPicker`). While it is `readOnly`, neither can change.
 */
export function ProjectNameField({
  icon,
  onIconChange,
  readOnly = false,
  ...props
}: {
  icon: ProjectIcon | null
  onIconChange: (icon: ProjectIcon | null) => void
} & ComponentProps<typeof InputGroupInput>) {
  const t = useMessages()
  const [open, setOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const id = useId()
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{t.projects.new.name}</Label>
      <Popover open={open && !readOnly} onOpenChange={setOpen}>
        <InputGroup>
          <InputGroupAddon>
            <PopoverTrigger
              render={
                <InputGroupButton
                  size="icon-xs"
                  aria-label={t.projects.icon.change}
                  data-testid="project-icon"
                />
              }
            >
              <ProjectGlyph icon={icon} />
            </PopoverTrigger>
          </InputGroupAddon>
          <InputGroupInput
            {...props}
            id={id}
            readOnly={readOnly}
            autoFocus
            spellCheck={false}
            autoComplete="off"
            maxLength={200}
            data-testid="project-name-input"
          />
        </InputGroup>
        <PopoverContent
          align="start"
          // It opens below, however little room there is, and stays there.
          collisionAvoidance={{ side: 'none' }}
          className="max-h-(--available-height) w-80 gap-2 [app-region:no-drag]"
          initialFocus={searchRef}
          aria-label={t.projects.icon.change}
          data-testid="project-icon-picker"
        >
          <ProjectIconPicker icon={icon} onPick={onIconChange} fieldRef={searchRef} />
        </PopoverContent>
      </Popover>
    </div>
  )
}
