import { ArrowLeft01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import { cn } from '../lib/utils'
import { sidebarDocked, useAppStore } from '../store/app-store'
import { canStep } from '../store/page-history'
import { Icon } from './icon'
import { MainHeader } from './main-header'
import { FRAME_BUTTON_CLASS, NavigationButton } from './navigation-button'
import { ProjectPickerButton } from './project-picker'
import { Button } from './ui/button'
import { SidebarTrigger } from './ui/sidebar'

/**
 * Where the navigation starts, in CSS pixels from the window's left edge: past
 * the traffic lights, which take x 15–75 at the position the main process
 * gives them, or where there are none, near the edge, which puts the trigger's
 * icon right above those of the sidebar's rows: in full screen, where macOS
 * hides them, and on Windows, whose buttons are at the other end.
 */
const NAVIGATION_START = { pastTrafficLights: 90, nearEdge: 10 }

/** Where the window's top row starts, in CSS pixels from its left edge. */
export function useNavigationStart(): number {
  const fullScreen = useAppStore((state) => state.fullScreen)
  return fullScreen || api.windowControls === 'custom'
    ? NAVIGATION_START.nearEdge
    : NAVIGATION_START.pastTrafficLights
}

/**
 * The button that shows and hides the sidebar, or the list of the settings'
 * pages in its place, at the start of the window's top row.
 */
export function SidebarToggle() {
  const t = useMessages()
  return (
    <NavigationButton label={t.window.toggleSidebar} shortcut="⌘B">
      <SidebarTrigger className={FRAME_BUTTON_CLASS} data-testid="toggle-sidebar" />
    </NavigationButton>
  )
}

/** When the sidebar has opened for sure, in milliseconds: it takes 200. */
const OPENED_AFTER = 300

/** Whether the row has the project: while the sidebar is closed, and until it has opened again. */
function useProjectShows(sidebarOpen: boolean): boolean {
  const [shows, setShows] = useState(!sidebarOpen)
  if (!sidebarOpen && !shows) setShows(true)
  useEffect(() => {
    if (!sidebarOpen) return
    const timer = setTimeout(() => setShows(false), OPENED_AFTER)
    return () => clearTimeout(timer)
  }, [sidebarOpen])
  return shows
}

/**
 * The window's top row, on its frame, whose blank parts drag the window. Above
 * the sidebar are its trigger, right of the traffic lights (on Windows, at the
 * row's left end), and at the sidebar's right end, buttons that go back and
 * forward among the pages shown. As the sidebar closes, these follow its edge
 * until they are beside the trigger, and next to them, the project the sidebar
 * would show comes out, which opens the list of all projects; all of them stay
 * there where the sidebar comes out over the page, below the row. The rest of the
 * row is the main area's (see `MainHeader`), which moves along; at its right
 * end, it leaves room for the window's buttons on Windows. The settings, which
 * have Back to app, leave it out.
 */
export function WindowNavigation() {
  const t = useMessages()
  const fullScreen = useAppStore((state) => state.fullScreen)
  const sidebarOpen = useAppStore(sidebarDocked)
  const projectShows = useProjectShows(sidebarOpen)
  const start = useNavigationStart()
  const canGoBack = useAppStore((state) => canStep(state.history, -1))
  const canGoForward = useAppStore((state) => canStep(state.history, 1))
  const goBack = useAppStore((state) => state.goBack)
  const goForward = useAppStore((state) => state.goForward)

  return (
    <nav
      aria-label={t.window.navigation}
      className="flex h-[40px] shrink-0 items-center pr-[calc(--spacing(2)+var(--window-controls-width))] [--sidebar-width:inherit] [app-region:drag]"
      data-testid="window-navigation"
      data-full-screen={fullScreen}
    >
      {/* As wide as the sidebar, or as what is in it without one, and cut off as it slides from one to the other. */}
      <div
        className={cn(
          'flex h-full min-w-0 items-center overflow-clip transition-[width] duration-200 ease-linear [--sidebar-width:inherit] [interpolate-size:allow-keywords] [overflow-clip-margin:4px] in-data-resizing:transition-none',
          sidebarOpen ? 'w-(--sidebar-width) shrink-0' : 'w-max',
        )}
      >
        {/* As wide as the sidebar, and sliding as it does, but no narrower than the buttons in it. */}
        <div
          className={cn(
            'flex min-w-max shrink-0 items-center gap-0.5 pr-2 transition-[width,padding] duration-200 ease-linear [--sidebar-width:inherit] *:[app-region:no-drag] in-data-resizing:transition-none',
            sidebarOpen ? 'w-(--sidebar-width)' : 'w-0',
          )}
          style={{ paddingLeft: start }}
        >
          <SidebarToggle />
          <div
            className={cn(
              'ml-auto flex transition-[gap] duration-200 ease-linear',
              sidebarOpen ? 'gap-2' : 'gap-0',
            )}
          >
            <NavigationButton label={t.window.back} shortcut="⌘[">
              <Button
                variant="ghost"
                size="icon-sm"
                className={FRAME_BUTTON_CLASS}
                disabled={!canGoBack}
                onClick={goBack}
                aria-label={t.window.back}
                data-testid="go-back"
              >
                <Icon icon={ArrowLeft01Icon} />
              </Button>
            </NavigationButton>
            <NavigationButton label={t.window.forward} shortcut="⌘]">
              <Button
                variant="ghost"
                size="icon-sm"
                className={FRAME_BUTTON_CLASS}
                disabled={!canGoForward}
                onClick={goForward}
                aria-label={t.window.forward}
                data-testid="go-forward"
              >
                <Icon icon={ArrowRight01Icon} />
              </Button>
            </NavigationButton>
          </div>
        </div>
        {/* Another one as the sidebar opens, whose list closes with it. */}
        {projectShows && <ProjectPickerButton key={String(sidebarOpen)} />}
      </div>
      <MainHeader />
    </nav>
  )
}
