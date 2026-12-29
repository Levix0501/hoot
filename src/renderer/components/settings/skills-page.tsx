import { PlusSignIcon } from '@hugeicons/core-free-icons'
import { cn } from 'cn'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { namesSkillSource, skillKey, type SkillPlace, type SkillRef } from '../../../shared/skills'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { removesSkill, skillGroups, type SkillEntry } from '../../lib/skill-list'
import { toast } from '../../lib/toast'
import { useBuiltins } from '../../store/builtins-store'
import { UNREAD, useSkills } from '../../store/skills-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Spinner } from '../ui/spinner'
import { AddSkills, useSkillSearch } from './add-skills'
import { OwnSkillView } from './own-skill-view'
import { SettingsNavToggle } from './settings-frame'
import { SkillView } from './skill-view'
import { PlaceMark, PlaceName, SkillsPane } from './skills-pane'

function NameRow({
  entry,
  current,
  reachable,
  onChoose,
  ref,
}: {
  entry: SkillEntry
  /** Whether the right side shows it. */
  current: boolean
  /** Whether Tab leads to it, from where the arrow keys lead to the others. */
  reachable: boolean
  onChoose: () => void
  ref: (row: HTMLButtonElement | null) => void
}) {
  const t = useMessages()
  const busy = useSkills((state) => state.busy.includes(entry.key))
  return (
    <button
      ref={ref}
      type="button"
      aria-current={current ? 'true' : undefined}
      tabIndex={reachable ? 0 : -1}
      onClick={onChoose}
      className={cn(
        // Below the heading that stays over the skills of its place.
        'mb-px flex h-7.5 w-full scroll-mt-9 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset',
        current && 'bg-accent font-medium',
      )}
      data-testid={`skill-row-${entry.key.replace('\n', '/')}`}
    >
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      {busy ? (
        <Spinner className="size-3.5 text-muted-foreground" />
      ) : (
        'skill' in entry &&
        entry.skill.outdated && (
          <span
            role="img"
            aria-label={t.settings.skills.updateAvailable}
            className="size-1.5 shrink-0 rounded-full bg-ring"
          />
        )
      )}
    </button>
  )
}

/** Updates every skill that has a newer version. */
function UpdateAll({ places }: { places: readonly SkillPlace[] }) {
  const t = useMessages()
  const busy = useSkills((state) => state.busy)
  const update = useSkills((state) => state.update)
  const outdated = places.flatMap(({ id, skills }) =>
    skills.filter((skill) => skill.outdated).map(({ name }) => ({ place: id, name })),
  )
  const waiting = outdated.filter((ref) => !busy.includes(skillKey(ref)))
  if (outdated.length === 0) return null
  return (
    <div className="shrink-0 p-2">
      <Button
        variant="secondary"
        size="sm"
        className="w-full"
        disabled={waiting.length === 0}
        onClick={() => void update(waiting)}
        data-testid="skills-update-all"
      >
        {waiting.length === 0 && <Spinner />}
        {t.settings.skills.updateCount(outdated.length)}
      </Button>
    </div>
  )
}

/**
 * The settings' Skills page: at the left the skills the user has, those of
 * every project and those of each, and at the right the one chosen, or where
 * the user adds some. A link pasted anywhere on it finds the skills there.
 */
export function SkillsPage() {
  const t = useMessages()
  const places = useSkills((state) => state.places)
  const refresh = useSkills((state) => state.refresh)
  const remove = useSkills((state) => state.remove)
  const own = useBuiltins((state) => state.builtins)?.skills
  const setSkillInstalled = useBuiltins((state) => state.setSkillInstalled)
  const search = useSkillSearch()
  const [chosen, setChosen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const rows = useRef(new Map<string, HTMLButtonElement>())

  const groups = skillGroups(places ?? [], own ?? [])
  const entries = groups.flatMap((group) => group.entries)
  const shown = entries.find(({ key }) => key === chosen) ?? entries[0]
  const addShown = adding || (places !== null && shown === undefined)

  // Also with what was done to them elsewhere, as by an agent, meanwhile.
  useEffect(() => {
    const read = () => void refresh()
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [refresh])

  const paste = (text: string) => {
    setAdding(true)
    search.look(text)
  }
  const latestPaste = useRef(paste)
  useEffect(() => {
    latestPaste.current = paste
  })
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (event.target instanceof Element && event.target.closest('input, textarea')) return
      const text = event.clipboardData?.getData('text/plain').trim() ?? ''
      if (!namesSkillSource(text)) return
      // Or the field, which has the keyboard from now on, would take it too.
      event.preventDefault()
      latestPaste.current(text)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const choose = (entry: SkillEntry) => {
    setAdding(false)
    setChosen(entry.key)
    rows.current.get(entry.key)?.focus()
  }
  /** The key of the skill whose row gets the focus next, what had it being gone. */
  const follows = useRef<string | null>(null)
  useEffect(() => {
    if (follows.current === null) return
    rows.current.get(follows.current)?.focus()
    follows.current = null
  })
  const showInstalled = (skill: SkillRef) => {
    setAdding(false)
    setChosen(skillKey(skill))
    follows.current = skillKey(skill)
  }
  /** Removes a skill, and shows the one below instead, or the one above the last. */
  const take = (entry: SkillEntry) => {
    const at = entries.indexOf(entry)
    const next = entries[at + 1] ?? entries[at - 1]
    if (next !== undefined) {
      setChosen(next.key)
      follows.current = next.key
    }
    if ('skill' in entry) {
      remove({ place: entry.place.id, name: entry.name })
    } else {
      setSkillInstalled(entry.name, false)
      toast.info(t.settings.skills.removed(entry.name), {
        action: { label: t.common.undo, onClick: () => setSkillInstalled(entry.name, true) },
      })
    }
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (shown === undefined) return
    const at = entries.indexOf(shown)
    let next: SkillEntry | undefined
    if (event.key === 'ArrowDown') next = entries[at + 1]
    else if (event.key === 'ArrowUp') next = entries[at - 1]
    else if (event.key === 'Home') next = entries[0]
    else if (event.key === 'End') next = entries.at(-1)
    else if (removesSkill(event, api.primaryModifier) && !addShown) take(shown)
    else return
    event.preventDefault()
    if (next !== undefined) choose(next)
  }

  return (
    <div className="flex min-w-0 flex-1 bg-background" data-testid="skills-page">
      <div className="flex w-[clamp(9.5rem,28%,13.5rem)] shrink-0 flex-col border-r">
        <div className="flex h-13 shrink-0 items-center gap-1.5 border-b pr-2 pl-4 @max-2xl/settings:pl-2">
          <SettingsNavToggle />
          <h1 className="min-w-0 flex-1 truncate text-base font-semibold">
            {t.settings.nav.skills}
          </h1>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t.settings.skills.add}
            aria-pressed={addShown}
            className="aria-pressed:bg-accent"
            onClick={() => setAdding(!addShown)}
            data-testid="skills-add"
          >
            <Icon icon={PlusSignIcon} />
          </Button>
        </div>
        <nav
          aria-label={t.settings.nav.skills}
          onKeyDown={onKeyDown}
          className="min-h-0 flex-1 overflow-y-auto pl-2 scrollbar-pr-2 fade-y-4 before:h-1 after:z-20 after:-mt-1"
          data-testid="skills-list"
        >
          {groups.map(({ place, entries: its }) => (
            <section
              key={place.id}
              aria-label={place.project?.name ?? t.settings.skills.global}
              className="mb-3"
              data-testid={`skills-of-${place.id}`}
            >
              <h2 className="sticky top-0 z-10 flex h-8 items-center gap-2 bg-linear-to-b from-background from-75% px-2 text-xs forced-colors:bg-background">
                <PlaceMark place={place} />
                <PlaceName place={place} className="font-semibold" />
              </h2>
              {its.map((entry) => (
                <NameRow
                  key={entry.key}
                  ref={(row) => {
                    if (row === null) rows.current.delete(entry.key)
                    else rows.current.set(entry.key, row)
                  }}
                  entry={entry}
                  current={!addShown && entry === shown}
                  reachable={entry === shown}
                  onChoose={() => choose(entry)}
                />
              ))}
            </section>
          ))}
        </nav>
        <UpdateAll places={places ?? []} />
      </div>
      {addShown ? (
        <AddSkills
          places={places ?? UNREAD}
          search={search}
          onInstalled={showInstalled}
          onClose={() => shown !== undefined && choose(shown)}
        />
      ) : shown === undefined ? (
        <SkillsPane testId="skills-unread" />
      ) : 'skill' in shown ? (
        <SkillView
          key={shown.key}
          place={shown.place}
          skill={shown.skill}
          onRemove={() => take(shown)}
        />
      ) : (
        <OwnSkillView
          key={shown.key}
          place={shown.place}
          skill={shown.own}
          onRemove={() => take(shown)}
        />
      )}
    </div>
  )
}
