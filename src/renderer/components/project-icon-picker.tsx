import {
  Apple01Icon,
  BulbIcon,
  Car03Icon,
  Flag02Icon,
  HandIcon,
  HashIcon,
  PawPrintIcon,
  SmileIcon,
  VolleyballIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import {
  PROJECT_ICON_COLORS,
  type ProjectIcon,
  type ProjectIconColor,
} from '../../shared/project-icons'
import {
  cellTo,
  EMOJI_FONT,
  EMOJI_GROUPS,
  findIcons,
  loadEmoji,
  ownIcons,
  type EmojiGroup,
  type IconChoice,
} from '../lib/icon-choices'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { Icon } from './icon'
import { GLYPH_COLORS, ProjectGlyph } from './project-glyph'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** What a project without an icon shows, which picking it makes it one again. */
const FOLDER: ProjectIcon = { kind: 'icon', name: 'folder', color: 'default' }

const isSame = (a: ProjectIcon, b: ProjectIcon): boolean =>
  a.kind === 'emoji'
    ? b.kind === 'emoji' && a.emoji === b.emoji
    : b.kind === 'icon' && a.name === b.name

/** How many icons a row of the list has. */
const COLUMNS = 8

/** The heights of a group of emoji, in pixels: its name, and a row with the gap after it. */
const NAME_HEIGHT = 28
const ROW_HEIGHT = 36

const GROUP_ICONS: Record<EmojiGroup, IconSvgElement> = {
  smileys: SmileIcon,
  people: HandIcon,
  nature: PawPrintIcon,
  food: Apple01Icon,
  travel: Car03Icon,
  activities: VolleyballIcon,
  objects: BulbIcon,
  symbols: HashIcon,
  flags: Flag02Icon,
}

/** A round button that is lit while it is the one chosen. */
const ROUND =
  'grid size-7 place-items-center rounded-full outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-accent'

/**
 * What picks the icon a project shows by, as its menu opens it: one of
 * Hoot's in a color, or an emoji, each kind on a page of its own under a
 * search field. Clear takes back the one it has. Each pick counts at once,
 * and what picks it stays open for another.
 *
 * The arrow keys go from the field into the list and through it, where what
 * is typed still goes into the field, and Enter there picks the first one
 * found.
 */
export function ProjectIconPicker({
  icon,
  onPick,
  fieldRef,
}: {
  icon: ProjectIcon | null
  onPick: (icon: ProjectIcon | null) => void
  /** The search field, which takes the keyboard focus as the picker opens. */
  fieldRef: RefObject<HTMLInputElement | null>
}) {
  const t = useMessages()
  const said = t.projects.icon
  const [page, setPage] = useState<ProjectIcon['kind']>(icon?.kind ?? 'icon')
  const [color, setColor] = useState<ProjectIconColor>(
    icon?.kind === 'icon' ? icon.color : 'default',
  )
  const [text, setText] = useState('')
  const [emoji, setEmoji] = useState<Record<EmojiGroup, IconChoice[]> | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current = true
    void loadEmoji().then((loaded) => {
      if (current) setEmoji(loaded)
    })
    return () => {
      current = false
    }
  }, [])

  const picked = icon ?? FOLDER
  const isSearching = text.trim() !== ''
  const groups: { name: EmojiGroup | null; choices: IconChoice[] }[] =
    page === 'icon'
      ? [{ name: null, choices: findIcons(ownIcons(t, color), text) }]
      : emoji === null
        ? []
        : isSearching
          ? [
              {
                name: null,
                choices: findIcons(
                  EMOJI_GROUPS.flatMap((name) => emoji[name]),
                  text,
                ),
              },
            ]
          : EMOJI_GROUPS.map((name) => ({ name, choices: emoji[name] }))
  const listed = groups.flatMap(({ choices }) => choices)
  /** The one the Tab key goes to. */
  const entered = listed.find((choice) => isSame(choice.icon, picked)) ?? listed[0]

  const pick = (next: ProjectIcon) =>
    onPick(isSame(next, FOLDER) && next.kind === 'icon' && next.color === 'default' ? null : next)

  const pickColor = (next: ProjectIconColor) => {
    setColor(next)
    if (picked.kind === 'icon') pick({ ...picked, color: next })
  }

  const showPage = (next: ProjectIcon['kind']) => {
    setPage(next)
    setText('')
    fieldRef.current?.focus()
  }

  const showGroup = (name: EmojiGroup) => {
    flushSync(() => setText(''))
    const list = listRef.current
    const group = list?.querySelector<HTMLElement>(`[data-group=${name}]`)
    if (list && group) list.scrollTop = group.offsetTop
  }

  const goTo = (at: number) => {
    const cell = listRef.current?.querySelectorAll('button')[at]
    ;(cell ?? fieldRef.current)?.focus()
  }

  const onFieldKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      goTo(0)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (isSearching && listed[0] !== undefined) pick(listed[0].icon)
    }
  }

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key.startsWith('Arrow')) {
      event.preventDefault()
      const at = [...event.currentTarget.querySelectorAll('button')].findIndex(
        (cell) => cell === event.target,
      )
      const sizes = groups.map(({ choices }) => choices.length)
      goTo(cellTo(event.key, at, sizes, COLUMNS))
    } else if (event.key.length === 1 && event.key !== ' ') {
      fieldRef.current?.focus()
    }
  }

  return (
    <>
      <div className="flex shrink-0 gap-1">
        {(['emoji', 'icon'] as const).map((kind) => (
          <Button
            key={kind}
            type="button"
            variant="ghost"
            size="xs"
            className="rounded-full px-2.5 text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
            aria-pressed={page === kind}
            onClick={() => showPage(kind)}
            data-testid={`project-icon-page-${kind}`}
          >
            {kind === 'emoji' ? said.emoji : said.icons}
          </Button>
        ))}
        {icon !== null && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-auto rounded-full px-2.5 text-muted-foreground"
            onClick={() => {
              setColor('default')
              onPick(null)
              fieldRef.current?.focus()
            }}
            data-testid="project-icon-clear"
          >
            {said.clear}
          </Button>
        )}
      </div>

      <Input
        ref={fieldRef}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onFieldKeyDown}
        spellCheck={false}
        autoComplete="off"
        placeholder={page === 'emoji' ? said.searchEmoji : said.searchIcons}
        aria-label={page === 'emoji' ? said.searchEmoji : said.searchIcons}
        className="h-7 shrink-0"
        data-testid="project-icon-search"
      />

      {page === 'icon' ? (
        <div
          role="group"
          aria-label={said.color}
          className="flex shrink-0 justify-between px-1"
          data-testid="project-icon-colors"
        >
          {PROJECT_ICON_COLORS.map((name) => (
            <button
              key={name}
              type="button"
              className={ROUND}
              aria-label={said.colors[name]}
              aria-pressed={name === color}
              onClick={() => pickColor(name)}
              data-color={name}
            >
              <span className={cn('size-4.5 rounded-full bg-current', GLYPH_COLORS[name])} />
            </button>
          ))}
        </div>
      ) : (
        <div className="flex shrink-0 justify-between px-1" data-testid="project-icon-groups">
          {EMOJI_GROUPS.map((name) => (
            <button
              key={name}
              type="button"
              className={cn(ROUND, 'text-muted-foreground hover:text-foreground')}
              aria-label={said.groups[name]}
              onClick={() => showGroup(name)}
              data-show-group={name}
            >
              <Icon icon={GROUP_ICONS[name]} className="size-4" />
            </button>
          ))}
        </div>
      )}

      <div
        ref={listRef}
        className={cn(
          'relative -mr-2 min-h-0 overflow-y-auto overscroll-contain scrollbar-pr-2 fade-y-2/popover before:-mb-2 after:-mt-2',
          page === 'icon' ? 'h-36' : 'h-63',
        )}
        onKeyDown={onListKeyDown}
        data-testid="project-icon-list"
      >
        {groups.map(({ name, choices }) => (
          <div
            key={name ?? page}
            role="group"
            aria-label={name === null ? undefined : said.groups[name]}
            data-group={name ?? undefined}
            // Laid out as it scrolls into view: there are many.
            style={{
              contentVisibility: name === null ? undefined : 'auto',
              containIntrinsicHeight:
                NAME_HEIGHT + Math.ceil(choices.length / COLUMNS) * ROW_HEIGHT,
            }}
          >
            {name !== null && (
              <p
                aria-hidden
                className="flex h-7 items-center px-1 text-xs font-medium text-muted-foreground"
              >
                {said.groups[name]}
              </p>
            )}
            <div className="grid grid-cols-8 justify-items-center gap-y-1 pb-1">
              {choices.map((choice) => (
                <button
                  key={choice.name + (choice.icon.kind === 'emoji' ? choice.icon.emoji : '')}
                  type="button"
                  className="grid size-8 place-items-center rounded-md text-2xl leading-none outline-none select-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:bg-accent"
                  style={choice.icon.kind === 'emoji' ? { fontFamily: EMOJI_FONT } : undefined}
                  tabIndex={choice === entered ? 0 : -1}
                  aria-label={choice.name}
                  aria-pressed={isSame(choice.icon, picked)}
                  onClick={() => pick(choice.icon)}
                  data-testid="project-icon-choice"
                >
                  {choice.icon.kind === 'emoji' ? (
                    choice.icon.emoji
                  ) : (
                    <ProjectGlyph icon={choice.icon} className="size-5" />
                  )}
                </button>
              ))}
            </div>
          </div>
        ))}
        {listed.length === 0 && isSearching && (
          <p className="pt-6 text-center text-muted-foreground">{t.common.noMatches}</p>
        )}
      </div>
    </>
  )
}
