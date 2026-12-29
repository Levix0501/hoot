import {
  ArchiveIcon,
  ArrowLeft02Icon,
  BotIcon,
  ComputerIcon,
  InformationCircleIcon,
  InternetIcon,
  Key01Icon,
  LibraryIcon,
  ScrollTextIcon,
  SunMoonIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useEffect, useId } from 'react'
import type { Messages } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { useAppStore, type SettingsSection } from '../../store/app-store'
import { sidebarDocks } from '../../store/window-columns'
import { FrameSidebar } from '../frame-sidebar'
import { Icon } from '../icon'
import { CARD_CLASS, MAIN_CARD_TOP } from '../main-card'
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../ui/sidebar'
import { SidebarToggle, useNavigationStart } from '../window-navigation'
import { AboutPage } from './about-page'
import { AgentsPage } from './agents-page'
import { AppearancePage } from './appearance-page'
import { ArchivePage } from './archive-page'
import { BrowserPage } from './browser-page'
import { ComputersPage } from './computers-page'
import { PromptsPage } from './prompts-page'
import { ProvidersPage } from './providers-page'
import { SkillsPage } from './skills-page'

interface SectionGroup {
  id: keyof Messages['settings']['groups']
  sections: ReadonlyArray<{ id: SettingsSection; icon: IconSvgElement }>
}

/**
 * The pages of the settings, in the groups and the order of their list, the first of which the
 * settings open on. The agents are among them where Hoot manages these.
 */
const SECTION_GROUPS: ReadonlyArray<SectionGroup> = [
  {
    id: 'general',
    sections: [
      { id: 'appearance', icon: SunMoonIcon },
      { id: 'computers', icon: ComputerIcon },
      { id: 'browser', icon: InternetIcon },
    ],
  },
  {
    id: 'ai',
    sections: [
      ...(api.manageAgents ? [{ id: 'agents' as const, icon: BotIcon }] : []),
      { id: 'providers', icon: Key01Icon },
      { id: 'skills', icon: LibraryIcon },
      { id: 'prompts', icon: ScrollTextIcon },
    ],
  },
  {
    id: 'other',
    sections: [
      { id: 'archive', icon: ArchiveIcon },
      { id: 'about', icon: InformationCircleIcon },
    ],
  },
]

/** The page of the settings to show: the first in their list until another is chosen. */
function useShownSection(): SettingsSection {
  return useAppStore((state) => state.settingsSection) ?? SECTION_GROUPS[0].sections[0].id
}

/**
 * Whether the keyboard focus is where text is typed, where Esc is the
 * field's, or in a form that has a use for Esc wherever in it that is.
 */
function focusInField(): boolean {
  const focused = document.activeElement
  return (
    focused instanceof HTMLElement &&
    (focused.isContentEditable ||
      focused.matches('input, textarea, select, form[data-takes-escape] *'))
  )
}

/**
 * Whether a dialog, such as the one asking whether to quit, a menu or a
 * select's list is open in the window. A select that was opened once keeps
 * its list in the page, hidden while it is closed.
 */
function overlayOpen(): boolean {
  const overlays = document.querySelectorAll(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
  )
  return [...overlays].some((overlay) => overlay.checkVisibility())
}

/**
 * Esc leaves the settings as going back does, unless a field or a dialog has a
 * use for it, or it puts away the list of their pages (see `FloatingBackdrop`).
 */
function useEscapeLeavesSettings(): void {
  const leaveSettings = useAppStore((state) => state.leaveSettings)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (focusInField() || overlayOpen()) return
      if (useAppStore.getState().floating !== null) return
      // Handled, so that the page shown next leaves this Esc alone.
      event.preventDefault()
      leaveSettings()
    }
    // In the capture phase, so that an open tooltip, which closes on Esc and
    // stops the key from going any further, cannot keep the settings shown.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [leaveSettings])
}

/**
 * The list of the settings' pages, on the window's frame, in the sidebar's
 * place and as wide; out over the page where that would be (see `FrameSidebar`).
 */
function SettingsNavigation() {
  const t = useMessages()
  const docks = useAppStore((state) => sidebarDocks(state.columns))
  const leaveSettings = useAppStore((state) => state.leaveSettings)
  const section = useShownSection()
  const selectSection = useAppStore((state) => state.selectSettingsSection)
  const titleId = useId()
  return (
    <FrameSidebar
      aria-label={t.sidebar.settings}
      className="inset-y-0"
      data-testid="settings-navigation"
    >
      {/* Its part of the window's top row, which drags the window. The traffic lights sit on it. */}
      {docks && <SidebarHeader className="h-[46px] shrink-0 [app-region:drag]" />}
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton onClick={leaveSettings} data-testid="settings-back-to-app">
                <Icon icon={ArrowLeft02Icon} />
                <span>{t.settings.backToApp}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        {SECTION_GROUPS.map((group) => (
          <SidebarGroup key={group.id}>
            <SidebarGroupLabel id={`${titleId}-${group.id}`}>
              {t.settings.groups[group.id]}
            </SidebarGroupLabel>
            {/*
              As far apart as the sessions' rows in the sidebar, so that the
              selected page's row and a hovered one next to it don't run together.
            */}
            <SidebarMenu aria-labelledby={`${titleId}-${group.id}`} className="gap-1">
              {group.sections.map(({ id, icon }) => (
                <SidebarMenuItem key={id}>
                  <SidebarMenuButton
                    isActive={id === section}
                    aria-current={id === section ? 'page' : undefined}
                    onClick={() => selectSection(id)}
                    data-testid={`settings-${id}`}
                  >
                    <Icon icon={icon} />
                    <span>{t.settings.nav[id]}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </FrameSidebar>
  )
}

/** The page of the settings to show. */
function SettingsPage() {
  switch (useShownSection()) {
    case 'providers':
      return <ProvidersPage />
    case 'skills':
      return <SkillsPage />
    case 'prompts':
      return <PromptsPage />
    case 'computers':
      return <ComputersPage />
    case 'browser':
      return <BrowserPage />
    case 'about':
      return <AboutPage />
    case 'archive':
      return <ArchivePage />
    case 'agents':
      return api.manageAgents ? <AgentsPage /> : <AppearancePage />
    default:
      return <AppearancePage />
  }
}

/**
 * Where the card of the page shown starts, in CSS pixels from the window's
 * top: as far as it is from the window's other edges, or below the top row
 * where that has something in it, which is the window's buttons on Windows, and
 * the one for the list in a window without a column for that (see `columns`).
 */
export function settingsCardTop(columns: number): number {
  return api.windowControls === 'traffic-lights' && sidebarDocks(columns) ? 8 : MAIN_CARD_TOP
}

/**
 * What the window shows in place of the sidebar and the main area while the
 * settings are the current page: the list of their pages, and one of these, on
 * a card as the main area's, each time they are entered the first.
 */
export function SettingsView() {
  useEscapeLeavesSettings()
  const columns = useAppStore((state) => state.columns)
  const start = useNavigationStart()
  const docks = sidebarDocks(columns)
  return (
    <>
      <SettingsNavigation />
      <div className="flex min-w-0 flex-1 flex-col">
        {/* The frame above the card, which drags the window. */}
        <div
          className="flex shrink-0 items-center *:[app-region:no-drag] [app-region:drag]"
          style={{ height: settingsCardTop(columns), paddingLeft: start }}
        >
          {!docks && <SidebarToggle />}
        </div>
        <div className={cn(CARD_CLASS, 'mr-2 mb-2 flex min-h-0 flex-1', !docks && 'ml-2')}>
          <SettingsPage />
        </div>
      </div>
    </>
  )
}
