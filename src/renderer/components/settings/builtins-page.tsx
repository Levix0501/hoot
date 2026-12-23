import { ChevronRightIcon } from 'lucide-react'
import { cn } from 'cn'
import { useState, type ReactNode } from 'react'
import { promptEdited, skillEdited, type Prompt, type Skill } from '../../../shared/builtins'
import { useMessages } from '../../lib/messages'
import { useBuiltins } from '../../store/builtins-store'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { BuiltInPanel, type BuiltInTarget } from './builtin-panel'
import { Group, RowControl } from './group'

/**
 * A prompt's or a skill's row: its name, Edited where it has the user's own
 * text, and what can be done with it. A click opens it in the panel.
 */
function BuiltInRow({
  name,
  edited,
  faint = false,
  selected,
  onOpen,
  action,
  testId,
}: {
  name: string
  /** What marks it as changed; `null` while it is as Hoot comes with it. */
  edited: string | null
  /** Whether it is not in use. */
  faint?: boolean
  /** Whether the panel shows it. */
  selected: boolean
  onOpen: () => void
  action?: ReactNode
  testId: string
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
      className={cn(
        'flex min-h-12 cursor-default items-center gap-3 px-4 py-2.5 outline-none hover:bg-muted/40 focus-visible:bg-muted/40',
        selected && 'bg-muted/60 hover:bg-muted/60',
      )}
      data-testid={testId}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className={cn('truncate text-sm font-medium', faint && 'text-muted-foreground')}>
          {name}
        </span>
        {edited !== null && <Badge variant="secondary">{edited}</Badge>}
      </span>
      {action && <RowControl>{action}</RowControl>}
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" />
    </div>
  )
}

/** Installs a skill in the sessions that start from now on, or uninstalls it from them. */
function InstallButton({ skill }: { skill: Skill }) {
  const t = useMessages()
  const setSkillInstalled = useBuiltins((state) => state.setSkillInstalled)
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => setSkillInstalled(skill.name, !skill.installed)}
      data-testid={`skill-${skill.installed ? 'uninstall' : 'install'}-${skill.name}`}
    >
      {skill.installed ? t.settings.builtins.uninstall : t.settings.builtins.install}
    </Button>
  )
}

/**
 * The settings' Prompts & Skills page: the prompts Hoot comes with, and the
 * skills it gives the agents of its sessions, each opening in the panel,
 * where the user edits it.
 */
export function BuiltinsPage() {
  const t = useMessages()
  const builtins = useBuiltins((state) => state.builtins)
  const [target, setTarget] = useState<BuiltInTarget>(null)
  const promptRow = (prompt: Prompt) => (
    <BuiltInRow
      key={prompt.id}
      name={t.settings.builtins.names[prompt.id]}
      edited={promptEdited(prompt) ? t.settings.builtins.editedPrompt : null}
      selected={target !== null && 'prompt' in target && target.prompt === prompt.id}
      onOpen={() => setTarget({ prompt: prompt.id })}
      testId={`prompt-row-${prompt.id}`}
    />
  )
  const skillRow = (skill: Skill) => (
    <BuiltInRow
      key={skill.name}
      name={skill.name}
      edited={skillEdited(skill) ? t.settings.builtins.editedSkill : null}
      faint={!skill.installed}
      selected={target !== null && 'skill' in target && target.skill === skill.name}
      onOpen={() => setTarget({ skill: skill.name })}
      action={<InstallButton skill={skill} />}
      testId={`skill-row-${skill.name}`}
    />
  )
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="builtins-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.builtins}</h1>
          {builtins !== null && (
            <>
              <Group title={t.settings.builtins.prompts} testId="prompts">
                {builtins.prompts.map(promptRow)}
              </Group>
              {builtins.skills.length > 0 && (
                <Group title={t.settings.builtins.skills} testId="skills">
                  {builtins.skills.map(skillRow)}
                </Group>
              )}
            </>
          )}
        </div>
      </div>
      <BuiltInPanel target={target} onClose={() => setTarget(null)} />
    </div>
  )
}
