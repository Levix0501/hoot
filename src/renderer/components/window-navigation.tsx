import { ArrowLeft02Icon, ArrowRight02Icon } from '@hugeicons/core-free-icons'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import { useAppStore } from '../store/app-store'
import { canStep } from '../store/page-history'
import { Icon } from './icon'
import { FRAME_BUTTON_CLASS, NavigationButton } from './navigation-button'
import { ProjectPickerButton } from './project-picker'
import { Button } from './ui/button'
import { SidebarTrigger } from './ui/sidebar'
import { TooltipProvider } from './ui/tooltip'

/**
 * Where the navigation starts, in CSS pixels from the window's left edge: past
 * the traffic lights, which take x 15–75 at the position the main process
 * gives them, or near the edge where there are none: in full screen, where
 * macOS hides them, and on Windows, whose buttons are at the other end.
 */
const NAVIGATION_START = { pastTrafficLights: 84, nearEdge: 8 }

/**
 * The window's top row, on its frame, whose blank parts drag the window: right
 * of the traffic lights (on Windows, at its left end), the sidebar's trigger,
 * and buttons that go back and forward among the pages shown; and while the
 * sidebar is closed, the project it would show, which opens the list of all of
 * them. The rest of the row is free; at its right end, it leaves room for the
 * window's buttons on Windows. The settings, which have Back to app, leave it
 * out. A button's tooltip shows once the pointer has rested on it for 700 ms,
 * and at once when the pointer comes from another button's within 300 ms.
 */
export function WindowNavigation() {
  const t = useMessages()
  const fullScreen = useAppStore((state) => state.fullScreen)
  const sidebarOpen = useAppStore((state) => state.sidebarOpen)
  const start =
    fullScreen || api.windowControls === 'custom'
      ? NAVIGATION_START.nearEdge
      : NAVIGATION_START.pastTrafficLights
  const canGoBack = useAppStore((state) => canStep(state.history, -1))
  const canGoForward = useAppStore((state) => canStep(state.history, 1))
  const goBack = useAppStore((state) => state.goBack)
  const goForward = useAppStore((state) => state.goForward)

  return (
    <nav
      aria-label={t.window.navigation}
      className="flex h-10 shrink-0 items-center gap-1 pr-[calc(--spacing(2)+var(--window-controls-width))] transition-[padding] duration-200 ease-linear [app-region:drag] *:[app-region:no-drag]"
      style={{ paddingLeft: start }}
      data-testid="window-navigation"
      data-full-screen={fullScreen}
    >
      <TooltipProvider delay={700} timeout={300}>
        <NavigationButton label={t.window.toggleSidebar} shortcut="⌘B">
          <SidebarTrigger className={FRAME_BUTTON_CLASS} data-testid="toggle-sidebar" />
        </NavigationButton>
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
            <Icon icon={ArrowLeft02Icon} />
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
            <Icon icon={ArrowRight02Icon} />
          </Button>
        </NavigationButton>
      </TooltipProvider>
      {!sidebarOpen && <ProjectPickerButton />}
    </nav>
  )
}
