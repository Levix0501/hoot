import { EventEmitter } from 'node:events'
import Conf from 'conf'
import { sidebarWidthWithin } from '../../shared/sidebar-width'

interface StoredSettings {
  /** Whether the sidebar was collapsed when it was last shown or hidden. */
  sidebarCollapsed?: boolean
  /** The sidebar's width in CSS pixels, as it was last resized. */
  sidebarWidth?: number
  /** The root of the project the sidebar showed last, another computer's as `remotePath` makes it. */
  sidebarProject?: string
  /** Which sessions have tabs, in the order of the tabs, by the keys the window gives them. */
  sessionTabs?: string[]
}

function isProjectRoot(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

/**
 * Whether the sidebar is expanded, how wide it is, which project it shows
 * and which sessions have tabs, kept in `settings.json` in the user data
 * directory, next to the launch settings, so that Hoot opens with them as they
 * were left. Conf reads the file before every change and writes all of it, so
 * the settings do not overwrite each other.
 */
export class SidebarStateStore extends EventEmitter<{ changed: [open: boolean] }> {
  private readonly config: Conf<StoredSettings>
  private expanded: boolean
  private sidebarWidth: number
  private shownProject: string | null
  private tabs: string[] | null

  constructor(directory: string) {
    super()
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    // Expanded until the sidebar is collapsed for the first time.
    this.expanded = this.config.get('sidebarCollapsed') !== true
    // The default width until the sidebar is resized for the first time.
    this.sidebarWidth = sidebarWidthWithin(this.config.get('sidebarWidth'))
    // The first project until one is chosen.
    const storedProject: unknown = this.config.get('sidebarProject')
    this.shownProject = isProjectRoot(storedProject) ? storedProject : null
    const storedTabs: unknown = this.config.get('sessionTabs')
    this.tabs = Array.isArray(storedTabs)
      ? storedTabs.filter((key) => typeof key === 'string')
      : null
  }

  get open(): boolean {
    return this.expanded
  }

  /** Records whether the sidebar is expanded and saves it. */
  setOpen(open: boolean): void {
    if (open === this.expanded) return
    this.expanded = open
    try {
      this.config.set('sidebarCollapsed', !open)
    } catch (error) {
      // The sidebar stays as it is until Hoot quits.
      console.error('Could not save the state of the sidebar:', error)
    }
    this.emit('changed', open)
  }

  /** The sidebar's width in CSS pixels. */
  get width(): number {
    return this.sidebarWidth
  }

  /** Records the sidebar's width, brought within its limits, and saves it. */
  setWidth(width: number): void {
    const within = sidebarWidthWithin(width)
    if (within === this.sidebarWidth) return
    this.sidebarWidth = within
    try {
      this.config.set('sidebarWidth', within)
    } catch (error) {
      // The sidebar keeps its width until Hoot quits.
      console.error('Could not save the width of the sidebar:', error)
    }
  }

  /** The root of the project the sidebar shows; `null` until one is chosen, for the first one. */
  get project(): string | null {
    return this.shownProject
  }

  /** Records which project the sidebar shows and saves it. */
  setProject(root: string): void {
    if (root === this.shownProject) return
    this.shownProject = root
    try {
      this.config.set('sidebarProject', root)
    } catch (error) {
      // The project stays shown until Hoot quits.
      console.error('Could not save the project of the sidebar:', error)
    }
  }

  /** Which sessions have tabs, by the keys of the tabs; `null` until it is recorded for the first time. */
  get sessionTabs(): string[] | null {
    return this.tabs
  }

  /** Records which sessions have tabs, by the keys of the tabs, and saves it. */
  setSessionTabs(keys: string[]): void {
    this.tabs = keys
    try {
      this.config.set('sessionTabs', keys)
    } catch (error) {
      // The tabs stay as they are until Hoot quits.
      console.error('Could not save which sessions have tabs:', error)
    }
  }
}
