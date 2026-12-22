import {
  ArchiveIcon,
  ArrowLeftIcon,
  BotIcon,
  InfoIcon,
  KeyRoundIcon,
  MonitorIcon,
  ScrollTextIcon,
  SunMoonIcon,
} from 'lucide-react'
import { useEffect, type ComponentType } from 'react'
import { api } from '../../lib/api'
import { useAppStore, type SettingsSection } from '../../store/app-store'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../ui/sidebar'
import { AboutPage } from './about-page'
import { AgentsPage } from './agents-page'
import { AppearancePage } from './appearance-page'
import { ArchivePage } from './archive-page'
import { BuiltinsPage } from './builtins-page'
import { ComputersPage } from './computers-page'
import { ProvidersPage } from './providers-page'

/**
 * The pages of the settings, in the order of their list: Agents first where Hoot manages them,
 * then the providers the agents run on, what Hoot tells them and the user's other computers,
 * About last.
 */
const SECTIONS: ReadonlyArray<{
  id: SettingsSection
  label: string
  icon: ComponentType
}> = [
  ...(api.manageAgents ? [{ id: 'agents' as const, label: 'Agents', icon: BotIcon }] : []),
  { id: 'providers', label: 'Providers', icon: KeyRoundIcon },
  { id: 'builtins', label: 'Prompts & Skills', icon: ScrollTextIcon },
  { id: 'computers', label: 'Computers', icon: MonitorIcon },
  { id: 'appearance', label: 'Appearance', icon: SunMoonIcon },
  { id: 'archive', label: 'Archive', icon: ArchiveIcon },
  { id: 'about', label: 'About', icon: InfoIcon },
]

/**
 * The page of the settings to show: the one chosen last since Hoot started,
 * the first in their list to begin with.
 */
function useShownSection(): SettingsSection {
  return useAppStore((state) => state.settingsSection) ?? SECTIONS[0].id
}

/** Whether the keyboard focus is where text is typed, where Esc is the field's. */
function focusInField(): boolean {
  const focused = document.activeElement
  return (
    focused instanceof HTMLElement &&
    (focused.isContentEditable || focused.matches('input, textarea, select'))
  )
}

/**
 * Whether a dialog, such as the one asking whether to quit, a menu or a
 * select's list is open in the window.
 */
function overlayOpen(): boolean {
  return (
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
    ) !== null
  )
}

/** Esc leaves the settings as going back does, unless a field or a dialog has a use for it. */
function useEscapeLeavesSettings(): void {
  const leaveSettings = useAppStore((state) => state.leaveSettings)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (focusInField() || overlayOpen()) return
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

/** The list of the settings' pages, in the sidebar's place and as wide. */
function SettingsNavigation() {
  const leaveSettings = useAppStore((state) => state.leaveSettings)
  const section = useShownSection()
  const selectSection = useAppStore((state) => state.selectSettingsSection)
  return (
    <Sidebar
      collapsible="none"
      aria-label="Settings"
      className="border-r"
      data-testid="settings-navigation"
    >
      {/*
        Its part of the window's top row, which drags the window. The traffic
        lights sit on it. It reaches over the right border, so that the line
        drags the window too.
      */}
      <SidebarHeader className="-mr-px h-11.5 shrink-0 [app-region:drag]" />
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton onClick={leaveSettings} data-testid="settings-back-to-app">
                <ArrowLeftIcon />
                <span>Back to app</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup>
          {/*
            As far apart as the sessions' rows in the sidebar, so that the
            selected page's row and a hovered one next to it don't run together.
          */}
          <SidebarMenu className="gap-1">
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <SidebarMenuItem key={id}>
                <SidebarMenuButton
                  isActive={id === section}
                  aria-current={id === section ? 'page' : undefined}
                  onClick={() => selectSection(id)}
                  data-testid={`settings-${id}`}
                >
                  <Icon />
                  <span>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}

/**
 * What the window shows in place of the sidebar and the main area while the
 * settings are the current page: the list of their pages, and the page of
 * theirs shown last since Hoot started, the first in their list to begin with.
 */
export function SettingsView() {
  useEscapeLeavesSettings()
  const section = useShownSection()
  return (
    <>
      <SettingsNavigation />
      {section === 'providers' ? (
        <ProvidersPage />
      ) : section === 'builtins' ? (
        <BuiltinsPage />
      ) : section === 'computers' ? (
        <ComputersPage />
      ) : section === 'about' ? (
        <AboutPage />
      ) : section === 'archive' ? (
        <ArchivePage />
      ) : section === 'agents' && api.manageAgents ? (
        <AgentsPage />
      ) : (
        <AppearancePage />
      )}
    </>
  )
}
