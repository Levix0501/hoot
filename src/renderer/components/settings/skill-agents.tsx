import { cn } from 'cn'
import { SKILL_FOLDERS, type SkillFolder } from '../../../shared/skills'
import { getTool, type CodingToolId } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'
import { ToolIcon } from '../tool-icon'
import { Checkbox } from '../ui/checkbox'
import { Label } from '../ui/label'
import { useInstalled } from './provider-catalog'
import { SkillField } from './skills-pane'

type ByFolder<T> = Record<SkillFolder, T>

/** A box whose tick may not be the user's to change, which it looks like then. */
export const BOX = 'transition-none data-disabled:opacity-50'

/** The agents on this computer, by the folder they look for skills in. */
export function useSkillAgents(): ByFolder<CodingToolId[]> {
  const installed = useInstalled()
  const lookingIn = (folder: SkillFolder) =>
    installed.filter((id) => (SKILL_FOLDERS[folder] as readonly CodingToolId[]).includes(id))
  return { shared: lookingIn('shared'), claude: lookingIn('claude') }
}

export interface SkillAgentsProps {
  agents: ByFolder<CodingToolId[]>
  on: ByFolder<boolean>
  /** Whose tick is not the user's to change. */
  locked: ByFolder<boolean>
  onChange: (folder: SkillFolder, on: boolean) => void
}

/**
 * Which agents have a skill, or are to get those installed, as the skills
 * program asks for them: those that share a folder together, which it calls
 * universal, and Claude Code, whose folder is its own.
 */
export function SkillAgents({ agents, on, locked, onChange }: SkillAgentsProps) {
  const t = useMessages()
  const folders = (['shared', 'claude'] as const).filter((folder) => agents[folder].length > 0)
  if (folders.length === 0) return null
  return (
    <SkillField label={t.settings.skills.agents} testId="skill-agents">
      <div className="flex min-w-0 flex-col">
        {folders.map((folder) => (
          <Label
            key={folder}
            className="items-start leading-7 font-normal not-has-data-disabled:cursor-pointer"
            data-testid={`skill-agents-${folder}`}
          >
            <Checkbox
              checked={on[folder]}
              disabled={locked[folder]}
              onCheckedChange={(next) => onChange(folder, next)}
              className={cn(BOX, 'my-1.5')}
              data-testid={`skill-agents-${folder}-box`}
            />
            <span className="flex min-w-0 flex-1 flex-wrap gap-x-3">
              {folder === 'shared' && <span>{t.settings.skills.universal}</span>}
              {/* Beside the word, or below it where there is little room. */}
              <span
                className={cn(
                  'flex flex-wrap gap-x-3',
                  folder === 'shared' && 'min-w-0 flex-1 basis-40 text-muted-foreground',
                )}
              >
                {agents[folder].map((id) => (
                  <span key={id} className="flex items-center gap-1.5">
                    <ToolIcon toolId={id} className="size-4" />
                    {getTool(id).label}
                  </span>
                ))}
              </span>
            </span>
          </Label>
        ))}
      </div>
    </SkillField>
  )
}
