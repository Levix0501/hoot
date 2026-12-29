import { ArrowLeft02Icon } from '@hugeicons/core-free-icons'
import { cn } from 'cn'
import { searchable } from '../../../shared/search'
import {
  placeHasSkill,
  type FoundSkill,
  type FoundSkills,
  type SkillPlace,
} from '../../../shared/skills'
import { useMessages } from '../../lib/messages'
import { useSkills } from '../../store/skills-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import { Label } from '../ui/label'
import { RadioGroup, RadioGroupItem } from '../ui/radio-group'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger } from '../ui/select'
import { Skeleton } from '../ui/skeleton'
import { Spinner } from '../ui/spinner'
import { ALL_BOX } from './provider-fields'
import { BOX, SkillAgents, type SkillAgentsProps } from './skill-agents'
import { SourceName } from './skill-sources'
import { PlaceMark, PlaceName, SkillField, SkillFields } from './skills-pane'

const ROW =
  'flex cursor-default items-center gap-3 rounded-lg px-2.5 text-sm not-has-data-disabled:cursor-pointer not-has-data-disabled:hover:bg-accent'

function FoundRow({
  skill,
  installed,
  picked,
  onPick,
}: {
  skill: FoundSkill
  /** Whether the place chosen has it. */
  installed: boolean
  picked: boolean
  onPick: (on: boolean) => void
}) {
  const t = useMessages()
  return (
    <label className={cn(ROW, 'py-2')} data-testid={`skill-found-${skill.name}`}>
      <Checkbox
        checked={installed || picked}
        disabled={installed}
        onCheckedChange={onPick}
        aria-label={skill.name}
        // Its row stays whole as the keyboard gets to it.
        className={cn(BOX, 'scroll-my-5')}
        data-list-stop=""
        data-testid={`skill-pick-${skill.name}`}
      />
      <span className="min-w-0 flex-1" data-user-text="">
        <span className="block truncate font-medium">{skill.name}</span>
        <span className="block truncate text-muted-foreground">{skill.description}</span>
      </span>
      {installed && (
        <span
          className="shrink-0 text-[0.8rem] text-muted-foreground"
          data-testid={`skill-installed-${skill.name}`}
        >
          {t.settings.skills.installed}
        </span>
      )}
    </label>
  )
}

/** The skills of a source, those the user asked for first, to tick those to install. */
export function Found({
  source,
  query,
  place,
  picked,
  onPick,
  onBack,
}: {
  source: Extract<FoundSkills, { skills: FoundSkill[] }>
  /** What the names of those shown have in them, as `searchable` has it. */
  query: string
  /** Where they are to be installed. */
  place: SkillPlace
  picked: readonly string[]
  onPick: (names: string[], on: boolean) => void
  onBack: () => void
}) {
  const t = useMessages()
  const shown = source.skills.filter(({ name }) => searchable(name).includes(query))
  const others = shown.map(({ name }) => name).filter((name) => !placeHasSkill(place, name))
  const ticked = others.filter((name) => picked.includes(name)).length
  const all = others.length > 0 && ticked === others.length
  return (
    <div data-testid="skills-found">
      <div className="flex h-9 items-center gap-1 pr-2.5 pl-1 text-sm">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t.settings.back}
          className="text-muted-foreground"
          onClick={onBack}
          data-testid="add-skills-back"
        >
          <Icon icon={ArrowLeft02Icon} />
        </Button>
        <SourceName {...source} testId="skills-found-source" />
      </div>
      {shown.length > 0 && source.skills.length > 1 && (
        <label className={cn(ROW, 'h-9')}>
          <Checkbox
            checked={all}
            indeterminate={ticked > 0 && !all}
            disabled={others.length === 0}
            onCheckedChange={() => onPick(others, !all)}
            className={cn(BOX, ALL_BOX)}
            data-list-stop=""
            data-testid="skills-pick-all"
          />
          {t.settings.skills.selectAll}
        </label>
      )}
      {shown.map((skill) => (
        <FoundRow
          key={skill.name}
          skill={skill}
          installed={placeHasSkill(place, skill.name)}
          picked={picked.includes(skill.name)}
          onPick={(on) => onPick([skill.name], on)}
        />
      ))}
      {shown.length === 0 && (
        <p className="px-2.5 py-2 text-sm text-muted-foreground" data-testid="skills-no-match">
          {t.common.noMatches}
        </p>
      )}
    </div>
  )
}

/** Stands for the skills of a source until they are found. */
export function Finding() {
  const t = useMessages()
  return (
    <div className="flex flex-col pt-18" role="status" aria-label={t.common.loading}>
      {[56, 40, 64, 48, 60].map((width) => (
        <div key={width} className="flex h-14 items-center gap-3 px-2.5">
          <Skeleton className="size-4 rounded-[4px]" />
          <div className="flex flex-1 flex-col gap-2.5">
            <Skeleton className="h-3 w-36" />
            <Skeleton className="h-3" style={{ width: `${width}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

interface ScopeFieldProps {
  places: readonly SkillPlace[]
  /** The place in a project that is chosen; `undefined` where there is no project. */
  project: SkillPlace | undefined
  inProject: boolean
  onProject: (place: string) => void
}

/** Whether skills are for every project or for one, and which. */
function ScopeField({ places, project, inProject, onProject }: ScopeFieldProps) {
  const t = useMessages()
  const choose = useSkills((state) => state.choose)
  return (
    <SkillField label={t.settings.skills.scope} testId="skill-scope">
      <RadioGroup
        value={inProject ? 'project' : 'global'}
        onValueChange={(scope) => choose({ inProject: scope === 'project' })}
        aria-label={t.settings.skills.scope}
        className="flex w-auto flex-wrap gap-x-4 gap-y-0"
      >
        <Label className="h-7 cursor-pointer font-normal">
          <RadioGroupItem value="global" data-testid="skill-scope-global" />
          {t.settings.skills.global}
        </Label>
        <Label className="h-7 font-normal not-has-data-disabled:cursor-pointer">
          <RadioGroupItem
            value="project"
            disabled={project === undefined}
            className={BOX}
            data-testid="skill-scope-project"
          />
          {t.common.project}
        </Label>
      </RadioGroup>
      {inProject && project !== undefined && (
        <Select value={project.id} onValueChange={(id) => id !== null && onProject(id)}>
          <SelectTrigger
            size="sm"
            aria-label={t.common.project}
            className="max-w-full min-w-0"
            data-testid="skill-project"
          >
            <PlaceMark place={project} />
            <PlaceName place={project} />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="start" className="w-auto max-w-96">
            <SelectGroup>
              {places
                .filter((place) => place.project !== null)
                .map((place) => (
                  <SelectItem
                    key={place.id}
                    value={place.id}
                    data-testid={`skill-project-${place.id}`}
                  >
                    <PlaceMark place={place} />
                    <PlaceName place={place} />
                  </SelectItem>
                ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      )}
    </SkillField>
  )
}

/**
 * What the skills program asks once the skills are ticked, in its order:
 * their scope and the agents that get them, and the button that installs them.
 */
export function InstallBar({
  scope,
  agents,
  count,
  installing,
}: {
  scope: ScopeFieldProps
  agents: SkillAgentsProps
  /** How many are ticked. */
  count: number
  installing: boolean
}) {
  const t = useMessages()
  return (
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2" data-testid="install-bar">
      {/* As wide as the agents are on one line; the button goes below where not both fit. */}
      <SkillFields className="min-w-0 flex-1 basis-128">
        <ScopeField {...scope} />
        <SkillAgents {...agents} />
      </SkillFields>
      <Button
        type="submit"
        size="sm"
        disabled={count === 0 || installing}
        className="ml-auto"
        data-testid="skills-install"
      >
        {installing && <Spinner />}
        {count > 1 ? t.settings.skills.installCount(count) : t.settings.skills.install}
      </Button>
    </div>
  )
}
