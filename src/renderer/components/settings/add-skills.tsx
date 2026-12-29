import {
  ArrowRight01Icon,
  Cancel01Icon,
  CornerDownLeftIcon,
  SearchIcon,
} from '@hugeicons/core-free-icons'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Skill } from '../../../shared/builtins'
import { searchable } from '../../../shared/search'
import {
  GLOBAL_PLACE,
  MAX_SKILL_SOURCE_LENGTH,
  namesSkillSource,
  placeHasSkill,
  skillKey,
  type FoundSkills,
  type SkillPlace,
  type SkillRef,
} from '../../../shared/skills'
import { api } from '../../lib/api'
import { rich, useMessages } from '../../lib/messages'
import { placeInProject } from '../../lib/skill-list'
import { useBuiltins } from '../../store/builtins-store'
import { useSkills } from '../../store/skills-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '../ui/input-group'
import { useSidebarProject } from '../use-sidebar-project'
import { Finding, Found, InstallBar } from './found-skills'
import { useSkillAgents } from './skill-agents'
import { HootMark, SKILL_SOURCES, SourceMark, type SkillSource } from './skill-sources'
import { SkillsPane } from './skills-pane'

/** What the user has done to add skills, which stays while they look at those they have. */
export interface SkillSearch {
  /** What is in the field: where to look for skills or, once some are found, part of a name. */
  text: string
  /** What the source has; `finding` while Hoot asks it, `null` before. */
  found: FoundSkills | 'finding' | null
  /** The names of the skills found that are ticked. */
  picked: string[]
  /** The place in a project chosen for them, by its id; `null` for none yet. */
  project: string | null
  /** Looks for the skills of a source. */
  look(source: string): void
  type(text: string): void
  /** Ticks skills, or takes their ticks away. */
  pick(names: string[], on: boolean): void
  chooseProject(place: string): void
  /** Lets go of the source, or gives it up. */
  leave(): void
}

/** The search of the Skills page, which lets go of what it found as the page closes. */
export function useSkillSearch(): SkillSearch {
  const [text, setText] = useState('')
  const [found, setFound] = useState<FoundSkills | 'finding' | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [project, chooseProject] = useState<string | null>(null)
  /** Which search what is shown is of: the answer to an earlier one is left aside. */
  const last = useRef(0)
  useEffect(() => () => api.endSkillSearch(), [])
  const end = () => {
    last.current += 1
    setFound(null)
    api.endSkillSearch()
  }
  return {
    text,
    found,
    picked,
    project,
    look(source) {
      last.current += 1
      const search = last.current
      setText(source)
      setFound('finding')
      void api.findSkills(source).then((answer) => {
        if (search !== last.current) return
        setFound(answer)
        if ('problem' in answer) return
        setText('')
        setPicked(answer.asked)
      })
    },
    type(value) {
      setText(value)
      if (found === 'finding' || (found !== null && 'problem' in found)) end()
    },
    pick(names, on) {
      setPicked((before) => [
        ...before.filter((name) => !names.includes(name)),
        ...(on ? names : []),
      ])
    },
    chooseProject,
    leave() {
      setText('')
      end()
    },
  }
}

/** Which of the skills found get installed, where and for whom, and what installs them. */
function useInstall(places: readonly SkillPlace[], search: SkillSearch) {
  const choices = useSkills((state) => state.choices)
  const busy = useSkills((state) => state.busy)
  const install = useSkills((state) => state.install)
  const agents = useSkillAgents()
  const worksIn = useSidebarProject()
  const project = placeInProject(
    places,
    search.project,
    worksIn?.kind === 'local' ? worksIn.project.id : null,
  )
  const everywhere = places.find(({ id }) => id === GLOBAL_PLACE)!
  const place = (choices.inProject ? project : undefined) ?? everywhere
  // Claude Code gets them in any case where its folder is that of the others, or there are none.
  const always = !place.apart || agents.shared.length === 0
  const claude = agents.claude.length > 0 && (always || choices.claude)
  const names = search.picked.filter((name) => !placeHasSkill(place, name))
  return {
    place,
    project,
    agents,
    claude,
    always,
    names,
    installing: names.some((name) => busy.includes(skillKey({ place: place.id, name }))),
    install: () => install(names, place.id, claude),
  }
}

const ROW =
  'flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent'

/** A skill Hoot comes with that the user removed, to install again. */
function OwnSkillRow({ skill }: { skill: Skill }) {
  const t = useMessages()
  const setSkillInstalled = useBuiltins((state) => state.setSkillInstalled)
  return (
    <div className={`${ROW} cursor-default`} data-testid={`own-skill-${skill.name}`}>
      <HootMark className="size-5" />
      <span className="min-w-0 truncate font-medium">{skill.name}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">
        {skill.text.description}
      </span>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setSkillInstalled(skill.name, true)}
        data-list-stop=""
        data-testid={`own-skill-install-${skill.name}`}
      >
        {t.settings.skills.install}
      </Button>
    </div>
  )
}

function SourceRow({ source, onLook }: { source: SkillSource; onLook: () => void }) {
  return (
    <button
      type="button"
      onClick={onLook}
      className={`${ROW} cursor-pointer`}
      data-list-stop=""
      data-testid={`skill-source-${source.source}`}
    >
      <SourceMark {...source} />
      <span className="font-medium">{source.name}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{source.source}</span>
      <Icon icon={ArrowRight01Icon} className="size-4 text-muted-foreground" />
    </button>
  )
}

/**
 * The right side of the Skills page while the user adds skills, as they do
 * with the skills program (`npx skills add`): a field that takes the address
 * of a source, or part of a name to pick one of those Hoot lists by; the
 * skills of the source, to tick; and below them, their scope, the agents that
 * get them, and the button that installs them. So are the keys: ↑ and ↓ move
 * along the skills, Space ticks one, and Enter installs those ticked.
 */
export function AddSkills({
  places,
  search,
  onInstalled,
  onClose,
}: {
  places: readonly SkillPlace[]
  search: SkillSearch
  /** Called with the first of the skills installed, once they are. */
  onInstalled: (skill: SkillRef) => void
  onClose: () => void
}) {
  const t = useMessages().settings.skills
  const { text, found, look, type, pick, leave } = search
  const { place, project, agents, claude, always, names, installing, install } = useInstall(
    places,
    search,
  )
  const choose = useSkills((state) => state.choose)
  const builtins = useBuiltins((state) => state.builtins)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const isShown = useRef(true)
  useEffect(() => {
    isShown.current = true
    return () => {
      isShown.current = false
    }
  }, [])

  const typed = searchable(text.trim())
  const isAddress = namesSkillSource(text)
  const matches = (...of: string[]) => of.some((name) => searchable(name).includes(typed))
  const own = (builtins?.skills ?? []).filter(
    (skill) => !skill.installed && matches('Hoot', skill.name),
  )
  const sources = SKILL_SOURCES.filter(({ name, source }) => matches(name, source))
  const opened = found !== null && found !== 'finding' && 'skills' in found ? found : null

  const lookFor = (source: string) => {
    look(source)
    // What was clicked goes, and the field keeps the keyboard.
    input.current?.focus()
  }
  const submit = async () => {
    if (names.length === 0 || installing) return
    const there = await install()
    pick(there, false)
    // Unless the user looks at something else by then.
    if (there.length === names.length && isShown.current) {
      onInstalled({ place: place.id, name: names[0]! })
    }
  }
  /** Clears the field, or goes back to the sources from one, or to the skills the user has. */
  const goBack = () => {
    if (text === '' && opened === null) return onClose()
    if (text === '') leave()
    else type('')
    input.current?.focus()
  }
  /** Enter in the field, which installs only where no text is in it. */
  const onEnter = (event: KeyboardEvent) => {
    if (opened !== null && text === '') return
    event.preventDefault()
    if (found === 'finding' || typed === '') return
    if (isAddress) return look(text)
    if (opened === null) {
      if (sources[0] !== undefined) look(sources[0].source)
      return
    }
    const first = opened.skills.find(({ name }) => matches(name) && !placeHasSkill(place, name))
    if (first !== undefined) pick([first.name], !names.includes(first.name))
  }
  /** Moves the keyboard from the field down the rows, or back up. */
  const move = (event: KeyboardEvent, by: number) => {
    const rows = list.current!.querySelectorAll<HTMLElement>(
      '[data-list-stop]:not([data-disabled])',
    )
    const stops = [input.current!, ...rows]
    const at = stops.indexOf(event.target as HTMLInputElement)
    const next = stops[at + by]
    if (at === -1 || next === undefined) return
    event.preventDefault()
    next.focus()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.nativeEvent.isComposing) return
    // The keys pressed in the list of projects, which opens elsewhere in the page, are its own.
    if (!event.currentTarget.contains(event.target as Node)) return
    if (event.key === 'ArrowDown') move(event, 1)
    if (event.key === 'ArrowUp') move(event, -1)
    if (event.key !== 'Escape') return
    event.preventDefault()
    goBack()
  }

  return (
    <form
      className="contents"
      data-takes-escape=""
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      onKeyDown={onKeyDown}
    >
      <SkillsPane
        testId="add-skills"
        top={
          <InputGroup>
            <InputGroupAddon>
              <Icon icon={SearchIcon} />
            </InputGroupAddon>
            <InputGroupInput
              ref={input}
              autoFocus
              value={text}
              onFocus={(event) => event.target.select()}
              onChange={(event) => type(event.target.value)}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData('text/plain').trim()
                if (!namesSkillSource(pasted)) return
                event.preventDefault()
                look(pasted)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) onEnter(event)
              }}
              maxLength={MAX_SKILL_SOURCE_LENGTH}
              spellCheck={false}
              autoComplete="off"
              placeholder={opened === null ? t.pasteLink : t.searchPlaceholder}
              aria-label={opened === null ? t.pasteLink : t.search}
              data-testid="add-skills-field"
            />
            {text !== '' && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label={t.clear}
                  onClick={goBack}
                  data-testid="add-skills-clear"
                >
                  <Icon icon={Cancel01Icon} />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
        }
        bottom={
          opened === null || isAddress ? undefined : (
            <InstallBar
              scope={{
                places,
                project,
                inProject: place.project !== null,
                onProject: search.chooseProject,
              }}
              agents={{
                agents,
                on: { shared: true, claude },
                locked: { shared: true, claude: always },
                onChange: (_folder, on) => choose({ claude: on }),
              }}
              count={names.length}
              installing={installing}
            />
          )
        }
      >
        <div ref={list} className="-mx-2.5 flex flex-col">
          {found === 'finding' ? (
            <Finding />
          ) : found !== null && 'problem' in found ? (
            <p
              className="px-2.5 py-2 text-sm wrap-anywhere text-destructive"
              role="alert"
              data-testid="add-skills-problem"
            >
              {found.problem}
            </p>
          ) : isAddress ? (
            <button
              type="button"
              onClick={() => lookFor(text)}
              className={`${ROW} cursor-pointer`}
              data-list-stop=""
              data-testid="add-skills-look"
            >
              <span className="min-w-0 flex-1 truncate">
                {rich(t.lookIn(<span className="font-medium">{text.trim()}</span>))}
              </span>
              <Icon icon={CornerDownLeftIcon} className="size-4 text-muted-foreground" />
            </button>
          ) : opened !== null ? (
            <Found
              source={opened}
              query={typed}
              place={place}
              picked={search.picked}
              onPick={pick}
              onBack={() => {
                leave()
                input.current?.focus()
              }}
            />
          ) : (
            <>
              {own.map((skill) => (
                <OwnSkillRow key={skill.name} skill={skill} />
              ))}
              {sources.map((source) => (
                <SourceRow
                  key={source.source}
                  source={source}
                  onLook={() => lookFor(source.source)}
                />
              ))}
              {own.length === 0 && sources.length === 0 && (
                <p
                  className="px-2.5 py-2 text-sm text-muted-foreground"
                  data-testid="add-skills-none"
                >
                  {t.noSources}
                </p>
              )}
            </>
          )}
        </div>
      </SkillsPane>
    </form>
  )
}
