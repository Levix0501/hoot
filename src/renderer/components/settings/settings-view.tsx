import {
  ArchiveIcon,
  BotIcon,
  Cancel01Icon,
  ComputerIcon,
  InformationCircleIcon,
  InternetIcon,
  Key01Icon,
  LibraryIcon,
  PackageIcon,
  ScrollTextIcon,
  SettingsIcon,
  SunMoonIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useId, useMemo, useRef, useState } from 'react'
import type { Messages } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { focusAfterOverlay, useAppStore, type SettingsSection } from '../../store/app-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '../ui/dialog'
import { AboutPage } from './about-page'
import { AgentsPage } from './agents-page'
import { AppearancePage } from './appearance-page'
import { ArchivePage } from './archive-page'
import { BrowserPage } from './browser-page'
import { ComputersPage } from './computers-page'
import { GeneralPage } from './general-page'
import { HarnessesPage } from './harnesses-page'
import { PromptsPage } from './prompts-page'
import { ProvidersPage } from './providers-page'
import { SettingsDialogContext } from './settings-frame'
import { SkillsPage } from './skills-page'

interface SectionGroup {
  id: keyof Messages['settings']['groups']
  sections: ReadonlyArray<{ id: SettingsSection; icon: IconSvgElement }>
}

/**
 * The pages of the settings, in the groups and the order of their list, the first of which the
 * settings open on. The agents and the harnesses are among them where Hoot manages these.
 */
const SECTION_GROUPS: ReadonlyArray<SectionGroup> = [
  {
    id: 'preferences',
    sections: [
      { id: 'general', icon: SettingsIcon },
      { id: 'appearance', icon: SunMoonIcon },
      { id: 'computers', icon: ComputerIcon },
      { id: 'browser', icon: InternetIcon },
    ],
  },
  {
    id: 'ai',
    sections: [
      ...(api.manageAgents
        ? [
            { id: 'agents' as const, icon: BotIcon },
            { id: 'harnesses' as const, icon: PackageIcon },
          ]
        : []),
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
 * Whether `target` is where text is typed, where Esc is the field's, or in a
 * form that has a use for Esc wherever in it that is. A slider's field takes no
 * text.
 */
function isEscapeField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.matches('input:not([type="range"]), textarea, select, form[data-takes-escape] *'))
  )
}

/**
 * Whether another dialog, menu or select list besides the settings dialog
 * itself is open in the window. A select that was opened once keeps its list
 * in the page, hidden while it is closed.
 */
function otherOverlayOpen(ownDialog: HTMLElement | null): boolean {
  const overlays = document.querySelectorAll(
    '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
  )
  return [...overlays].some((overlay) => overlay !== ownDialog && overlay.checkVisibility())
}

const NAV_ITEM_CLASS =
  'flex h-7.5 w-full cursor-pointer items-center gap-2 overflow-hidden rounded-lg px-2 text-left text-sm text-sidebar-foreground ring-sidebar-ring outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0 [&>span:last-child]:truncate'

/**
 * The list of the settings' pages, docked on the left of the dialog and
 * sliding in over the page when the dialog is narrow.
 */
function SettingsNavigation({
  mobileOpen,
  onCloseMobile,
}: {
  mobileOpen: boolean
  onCloseMobile: () => void
}) {
  const t = useMessages()
  const section = useShownSection()
  const selectSection = useAppStore((state) => state.selectSettingsSection)
  const titleId = useId()
  return (
    <>
      {mobileOpen && (
        <div
          aria-hidden
          className="fixed inset-0 z-20 hidden bg-black/15 @max-2xl/settings:absolute @max-2xl/settings:block"
          onClick={onCloseMobile}
        />
      )}
      <nav
        aria-label={t.sidebar.settings}
        data-testid="settings-navigation"
        className={cn(
          'flex w-52 shrink-0 flex-col gap-2 overflow-y-auto border-r bg-sidebar pl-2 text-sidebar-foreground scrollbar-pr-2 sidebar-colors fade-y-2.5 before:-mb-2 after:-mt-2',
          '@max-2xl/settings:absolute @max-2xl/settings:inset-y-0 @max-2xl/settings:left-0 @max-2xl/settings:z-20 @max-2xl/settings:shadow-xl @max-2xl/settings:transition-transform @max-2xl/settings:duration-150',
          !mobileOpen &&
            '@max-2xl/settings:-translate-x-full @max-2xl/settings:pointer-events-none',
        )}
      >
        {SECTION_GROUPS.map((group) => (
          <div key={group.id} className="flex flex-col px-1">
            <div
              id={`${titleId}-${group.id}`}
              className="flex h-7 shrink-0 items-center px-2 text-xs font-medium text-sidebar-foreground/70"
            >
              {t.settings.groups[group.id]}
            </div>
            {/*
              As far apart as the sessions' rows in the sidebar, so that the
              selected page's row and a hovered one next to it don't run together.
            */}
            <ul aria-labelledby={`${titleId}-${group.id}`} className="flex flex-col gap-1">
              {group.sections.map(({ id, icon }) => {
                const active = id === section
                return (
                  <li key={id}>
                    <button
                      type="button"
                      data-active={active || undefined}
                      aria-current={active ? 'page' : undefined}
                      className={NAV_ITEM_CLASS}
                      onClick={() => {
                        selectSection(id)
                        onCloseMobile()
                      }}
                      data-testid={`settings-${id}`}
                    >
                      <Icon icon={icon} />
                      <span>{t.settings.nav[id]}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
    </>
  )
}

/** The page of the settings to show. */
function SettingsPage() {
  switch (useShownSection()) {
    case 'appearance':
      return <AppearancePage />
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
      return api.manageAgents ? <AgentsPage /> : <GeneralPage />
    case 'harnesses':
      return api.manageAgents ? <HarnessesPage /> : <GeneralPage />
    default:
      return <GeneralPage />
  }
}

/**
 * The settings dialog: a centered modal capped to a comfortable width on wide
 * screens, with the settings navigation on the left and the active settings
 * page on the right.
 */
export function SettingsDialog() {
  const t = useMessages()
  const open = useAppStore((state) => state.settingsOpen)
  const leaveSettings = useAppStore((state) => state.leaveSettings)
  const [navOpen, setNavOpen] = useState(false)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const panelContainerRef = useRef<HTMLDivElement | null>(null)
  const contextValue = useMemo(
    () => ({
      panelContainer: panelContainerRef,
      toggleNav: () => setNavOpen((current) => !current),
    }),
    [],
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return
        if (details.reason === 'escape-key') {
          if (navOpen) {
            details.cancel()
            setNavOpen(false)
            return
          }
          const native = details.event
          if (
            (native instanceof KeyboardEvent &&
              (native.defaultPrevented || isEscapeField(native.target))) ||
            isEscapeField(document.activeElement) ||
            otherOverlayOpen(dialogRef.current)
          ) {
            details.cancel()
            return
          }
        }
        setNavOpen(false)
        leaveSettings()
      }}
    >
      <DialogContent
        ref={dialogRef}
        showCloseButton={false}
        initialFocus={dialogRef}
        finalFocus={focusAfterOverlay}
        // Placed by its edges and margins instead of translate(-50%, -50%) so
        // no transform creates a containing block for fixed InternalBackdrop
        // of side sheets portaled into this dialog. Its size follows the
        // interface's font size at once, which the duration it opens in
        // would draw out: `transition-none`.
        className="inset-x-0 top-14 m-auto flex h-[calc(100%-7rem)] w-[min(64rem,calc(100%-4rem))] max-w-none translate-none gap-0 rounded-2xl bg-background p-0 shadow-xl transition-none max-[760px]:top-[3.25rem] max-[760px]:h-[calc(100%-4rem)] max-[760px]:w-[calc(100%-1.5rem)] sm:max-w-none dark:shadow-black/50"
        data-testid="settings-dialog"
      >
        <DialogTitle className="sr-only">{t.sidebar.settings}</DialogTitle>
        <SettingsDialogContext.Provider value={contextValue}>
          <div
            ref={panelContainerRef}
            className="@container/settings relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-[inherit]"
          >
            <SettingsNavigation mobileOpen={navOpen} onCloseMobile={() => setNavOpen(false)} />
            <div className="flex min-h-0 min-w-0 flex-1">
              <SettingsPage />
            </div>
            <DialogClose
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="absolute top-3 right-3 z-20 text-muted-foreground hover:text-foreground"
                  data-testid="settings-close"
                />
              }
            >
              <Icon icon={Cancel01Icon} />
              <span className="sr-only">{t.common.close}</span>
            </DialogClose>
          </div>
        </SettingsDialogContext.Provider>
      </DialogContent>
    </Dialog>
  )
}
