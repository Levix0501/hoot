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
  /** The roots of the projects whose tabs are hidden, made the same way; every other one has its tab. */
  hiddenProjects?: string[]
  /** The ids of the projects collapsed in the sidebar; every other project is expanded. */
  collapsedProjects?: number[]
  /** The ids of the other computers whose groups are collapsed; every other one is expanded. */
  collapsedComputers?: string[]
}

function isProjectRoot(value: unknown): value is string {
  return typeof value === 'string' && value !== ''
}

function isProjectId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

/** The SHA-256 fingerprint of another computer's certificate, in hex, which is its id. */
function isComputerId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

/**
 * Whether the sidebar is expanded, how wide it is, which project it shows,
 * which projects' tabs are hidden, and which projects and other computers
 * are collapsed in it, kept in `settings.json` in the user data directory,
 * next to the launch settings, so that Hoot opens with them as they were
 * left. Conf reads the file before every change and writes all of it, so the
 * settings do not overwrite each other.
 */
export class SidebarStateStore extends EventEmitter<{ changed: [open: boolean] }> {
  private readonly config: Conf<StoredSettings>
  private expanded: boolean
  private sidebarWidth: number
  private shownProject: string | null
  private hidden: string[]
  private collapsed: Set<number>
  private collapsedComputerIds: Set<string>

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
    // A project has its tab until it is hidden for the first time.
    const storedHidden: unknown = this.config.get('hiddenProjects')
    this.hidden = Array.isArray(storedHidden) ? storedHidden.filter(isProjectRoot) : []
    // A project is expanded until it is collapsed for the first time.
    const stored: unknown = this.config.get('collapsedProjects')
    this.collapsed = new Set(Array.isArray(stored) ? stored.filter(isProjectId) : [])
    // So is another computer's group.
    const storedComputers: unknown = this.config.get('collapsedComputers')
    this.collapsedComputerIds = new Set(
      Array.isArray(storedComputers) ? storedComputers.filter(isComputerId) : [],
    )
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

  /** The roots of the projects whose tabs are hidden. */
  get hiddenProjects(): string[] {
    return this.hidden
  }

  /** Records which projects' tabs are hidden, by their roots, and saves them. */
  setHiddenProjects(roots: string[]): void {
    this.hidden = roots
    try {
      this.config.set('hiddenProjects', roots)
    } catch (error) {
      // The tabs stay as they are until Hoot quits.
      console.error("Could not save which projects' tabs are hidden:", error)
    }
  }

  /** The ids of the projects collapsed in the sidebar. */
  get collapsedProjects(): number[] {
    return [...this.collapsed]
  }

  /** Records whether a project is collapsed in the sidebar and saves it. */
  setProjectCollapsed(id: number, collapsed: boolean): void {
    if (this.collapsed.has(id) === collapsed) return
    if (collapsed) this.collapsed.add(id)
    else this.collapsed.delete(id)
    this.saveCollapsedProjects()
  }

  /**
   * Forgets whether the projects other than `ids`, the projects in the list,
   * were collapsed: a project added to the list, also one added again, is
   * expanded.
   */
  retainProjects(ids: Iterable<number>): void {
    const listed = new Set(ids)
    const kept = [...this.collapsed].filter((id) => listed.has(id))
    if (kept.length === this.collapsed.size) return
    this.collapsed = new Set(kept)
    this.saveCollapsedProjects()
  }

  private saveCollapsedProjects(): void {
    try {
      this.config.set('collapsedProjects', [...this.collapsed])
    } catch (error) {
      // The projects stay as they are until Hoot quits.
      console.error('Could not save which projects are collapsed:', error)
    }
  }

  /** The ids of the other computers whose groups are collapsed in the sidebar. */
  get collapsedComputers(): string[] {
    return [...this.collapsedComputerIds]
  }

  /** Records whether another computer's group is collapsed in the sidebar and saves it. */
  setComputerCollapsed(id: string, collapsed: boolean): void {
    if (this.collapsedComputerIds.has(id) === collapsed) return
    if (collapsed) this.collapsedComputerIds.add(id)
    else this.collapsedComputerIds.delete(id)
    this.saveCollapsedComputers()
  }

  /**
   * Forgets whether the computers other than `ids`, the ones added, had
   * their groups collapsed: a computer added again is expanded.
   */
  retainComputers(ids: Iterable<string>): void {
    const added = new Set(ids)
    const kept = [...this.collapsedComputerIds].filter((id) => added.has(id))
    if (kept.length === this.collapsedComputerIds.size) return
    this.collapsedComputerIds = new Set(kept)
    this.saveCollapsedComputers()
  }

  private saveCollapsedComputers(): void {
    try {
      this.config.set('collapsedComputers', [...this.collapsedComputerIds])
    } catch (error) {
      // The groups stay as they are until Hoot quits.
      console.error('Could not save which computers are collapsed:', error)
    }
  }
}
