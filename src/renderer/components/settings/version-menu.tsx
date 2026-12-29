import {
  ArrowDown01Icon,
  CircleArrowUp02Icon,
  Delete02Icon,
  HistoryIcon,
  ShieldCheckIcon,
  SquareLock01Icon,
} from '@hugeicons/core-free-icons'
import { belowMinimumVersion, type AgentFollow, type AgentState } from '../../../shared/agents'
import { getCodingTool } from '../../../shared/tools'
import { currentLanguage } from '../../../shared/i18n/messages'
import { rich, useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { Icon } from '../icon'
import { DESTRUCTIVE_SUB_TRIGGER } from '../menu-parts'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

/** A copy of an agent the user asked to uninstall, which the confirmation names. */
export interface UninstallAsk {
  /** Its command's path. */
  path: string
  version: string | null
  /** Whether it is the copy in use, which the agent's sessions run. */
  inUse: boolean
}

/** A version the menu lists, with the day it came out as the list writes it. */
interface VersionChoice {
  version: string
  date: string
  installed: boolean
}

/** A day as the menu writes it: Nov 23 in English, with the year only when it is not this one. */
function shortDate(day: string | null): string {
  if (day === null) return ''
  const date = new Date(`${day}T12:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString(currentLanguage(), {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
}

/** Whether a version is one Hoot works with (see `minimumVersion`). */
function usable(agent: AgentState, version: string): boolean {
  return !belowMinimumVersion(agent.id, version)
}

/**
 * The versions the menu lists: those the agent offers, with the installed
 * one where they lack it, unless it is older than the oldest Hoot works with.
 */
function versionsOf(agent: AgentState): VersionChoice[] {
  const installed = agent.installation?.version ?? null
  const list = (agent.releases ?? []).map((release) => ({
    version: release.version,
    date: shortDate(release.date),
    installed: release.version === installed,
  }))
  if (
    installed !== null &&
    usable(agent, installed) &&
    list.length > 0 &&
    !list.some((choice) => choice.installed)
  ) {
    list.unshift({ version: installed, date: '', installed: true })
  }
  return list
}

/** What the agent follows, as the value of the menu's radio items. */
function selectedOf(follow: AgentFollow): string {
  return follow.kind === 'stay' ? follow.version : follow.kind
}

/** What a radio item's value asks the agent to follow. */
function followOf(value: string): AgentFollow {
  if (value === 'latest' || value === 'stable') return { kind: value }
  return { kind: 'stay', version: value }
}

/**
 * The version Stay keeps: the one the agent stays on, or else the installed
 * one, unless it is older than the oldest Hoot works with.
 */
function stayVersionOf(agent: AgentState): string | null {
  if (agent.follow.kind === 'stay') return agent.follow.version
  const installed = agent.installation?.version ?? null
  return installed !== null && usable(agent, installed) ? installed : null
}

function isPending(agent: AgentState): boolean {
  return agent.operation?.status === 'waiting' || agent.operation?.status === 'running'
}

const MUTED_ICON = 'text-muted-foreground'

/** A channel's row: its icon, its name, and the version it is on now. */
function ChannelText({ stable, version }: { stable: boolean; version: string | null }) {
  const t = useMessages()
  return (
    <>
      <Icon icon={stable ? ShieldCheckIcon : CircleArrowUp02Icon} className={MUTED_ICON} />
      <span className="flex-1">{stable ? t.settings.agents.stable : t.settings.agents.latest}</span>
      {version !== null && (
        <span className="text-xs text-muted-foreground tabular-nums">{version}</span>
      )}
    </>
  )
}

/**
 * Uninstall, at the menu's foot: one item for the copy in use, or, where the
 * computer has others, a submenu of every copy, the one in use first.
 */
function UninstallEntry({
  agent,
  onUninstall,
}: {
  agent: AgentState
  onUninstall: (ask: UninstallAsk) => void
}) {
  const t = useMessages()
  const installation = agent.installation
  if (installation === null) return null
  const id = agent.id
  const pending = isPending(agent)
  if (agent.copies.length === 0) {
    return (
      <DropdownMenuItem
        variant="destructive"
        disabled={pending}
        onClick={() =>
          onUninstall({ path: installation.path, version: installation.version, inUse: true })
        }
        data-testid={`agent-uninstall-${id}`}
      >
        <Icon icon={Delete02Icon} />
        {t.settings.agents.uninstall}
      </DropdownMenuItem>
    )
  }
  const copies = [
    {
      path: installation.path,
      version: installation.version,
      removable: installation.removable,
      status: t.settings.agents.inUse,
      inUse: true,
    },
    ...agent.copies.map((copy) => ({
      path: copy.path,
      version: copy.version,
      removable: copy.removable,
      status: copy.runs ? '' : t.settings.agents.doesNotRun,
      inUse: false,
    })),
  ]
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger
        data-variant="destructive"
        disabled={pending}
        className={DESTRUCTIVE_SUB_TRIGGER}
        data-testid={`agent-uninstall-${id}`}
      >
        <Icon icon={Delete02Icon} />
        {t.settings.agents.uninstall}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent
        className="w-auto min-w-48"
        data-testid={`agent-uninstall-menu-${id}`}
      >
        {copies.map((copy, index) => (
          <DropdownMenuItem
            key={copy.path}
            disabled={pending || !copy.removable}
            onClick={() =>
              onUninstall({ path: copy.path, version: copy.version, inUse: copy.inUse })
            }
            data-testid={`agent-uninstall-copy-${id}-${index}`}
          >
            <span className="tabular-nums">{copy.version ?? t.settings.agents.unknownVersion}</span>
            <span className="ml-auto pl-3 text-xs whitespace-nowrap text-muted-foreground">
              {copy.status}
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/** Brings the checked version into sight when the list opens scrolled away from it. */
function revealChecked(list: HTMLDivElement | null) {
  const item = list?.querySelector<HTMLElement>('[aria-checked="true"]')
  if (!list || !item) return
  const top = item.offsetTop
  if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTop = top - (list.clientHeight - item.offsetHeight) / 2
  }
}

/**
 * The version button of an installed agent's row, with a lock while it
 * stays on its version, and its menu: what it follows, its latest version,
 * Claude Code's Stable, or staying on the installed one, unless Hoot needs a
 * newer one; the other versions it offers, newest first, those Hoot works
 * with, picking one of which installs it and stays on it; and Uninstall. Where Hoot cannot install versions in its place, only
 * Latest and Stay are offered; for an agent Hoot can install the latest
 * version of alone, as Antigravity CLI, only Uninstall, and where it cannot
 * uninstall it either, the version is no button.
 */
export function VersionMenu({
  agent,
  onUninstall,
}: {
  agent: AgentState
  onUninstall: (ask: UninstallAsk) => void
}) {
  const t = useMessages()
  const setFollow = useAppStore((state) => state.setAgentFollow)
  const installation = agent.installation
  if (installation === null || installation.version === null) return null
  const id = agent.id
  const follows = getCodingTool(id).versions
  const uninstallable = installation.removable || agent.copies.some((copy) => copy.removable)
  if (!follows && !uninstallable) {
    return (
      <span
        className="shrink-0 px-2 text-xs text-muted-foreground tabular-nums"
        data-testid={`agent-version-${id}`}
      >
        {installation.version}
      </span>
    )
  }
  const pending = isPending(agent)
  const switchable = installation.switchable
  const versions = switchable ? versionsOf(agent) : []
  const stable = id === 'claude' && switchable && agent.stable !== null ? agent.stable : null
  const stayOn = stayVersionOf(agent)
  const selected = selectedOf(agent.follow)
  const pick = (value: unknown) => setFollow(id, followOf(String(value)))
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0 font-normal text-muted-foreground"
            data-testid={`agent-version-${id}`}
          />
        }
      >
        {agent.follow.kind === 'stay' && (
          <Icon icon={SquareLock01Icon} className="size-3" data-testid={`agent-lock-${id}`} />
        )}
        {installation.version}
        <Icon icon={ArrowDown01Icon} className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56" data-testid={`agent-version-menu-${id}`}>
        {follows && (
          <DropdownMenuRadioGroup value={selected} onValueChange={pick}>
            <DropdownMenuRadioItem
              closeOnClick
              value="latest"
              disabled={pending}
              data-testid={`agent-follow-latest-${id}`}
            >
              <ChannelText stable={false} version={agent.latest} />
            </DropdownMenuRadioItem>
            {stable !== null && (
              <DropdownMenuRadioItem
                closeOnClick
                value="stable"
                disabled={pending}
                data-testid={`agent-follow-stable-${id}`}
              >
                <ChannelText stable version={stable} />
              </DropdownMenuRadioItem>
            )}
            {stayOn !== null && (
              <DropdownMenuRadioItem
                closeOnClick
                value={stayOn}
                disabled={pending}
                data-testid={`agent-follow-stay-${id}`}
              >
                <Icon icon={SquareLock01Icon} className={MUTED_ICON} />
                <span className="flex-1">
                  {rich(t.settings.agents.stayOn(<span className="tabular-nums">{stayOn}</span>))}
                </span>
              </DropdownMenuRadioItem>
            )}
          </DropdownMenuRadioGroup>
        )}
        {follows && versions.length > 1 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuSub>
              <DropdownMenuSubTrigger disabled={pending} data-testid={`agent-other-versions-${id}`}>
                <Icon icon={HistoryIcon} className={MUTED_ICON} />
                {t.settings.agents.otherVersions}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent
                ref={revealChecked}
                className="max-h-[min(20rem,var(--available-height))] w-auto min-w-60 py-0 fade-y-2/popover before:-mb-1 after:-mt-1"
                data-testid={`agent-versions-${id}`}
              >
                <DropdownMenuRadioGroup value={selected} onValueChange={pick}>
                  {versions.map((choice) => (
                    <DropdownMenuRadioItem
                      closeOnClick
                      key={choice.version}
                      value={choice.version}
                      data-testid={`agent-pick-${id}-${choice.version}`}
                    >
                      <span className="tabular-nums">{choice.version}</span>
                      {choice.installed && (
                        <Badge
                          variant="outline"
                          className="h-4.5 px-1.5 font-normal text-muted-foreground"
                          data-testid={`agent-installed-${id}`}
                        >
                          {t.settings.agents.installed}
                        </Badge>
                      )}
                      <span className="ml-auto pl-3 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {choice.date}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
        {uninstallable && (
          <>
            {follows && <DropdownMenuSeparator />}
            <UninstallEntry agent={agent} onUninstall={onUninstall} />
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
