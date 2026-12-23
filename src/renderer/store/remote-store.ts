import { create } from 'zustand'
import { messages } from '../../shared/i18n/messages'
import {
  parseRemotePath,
  type AddComputerResult,
  type RemoteComputer,
  type RemoteState,
} from '../../shared/remote'
import { api } from '../lib/api'
import { toast } from '../lib/toast'

interface RemoteStoreState {
  /** This computer's sharing, the computers paired with it and the ones it connects to, once read. */
  remote: RemoteState | null
  /** The ids of the computers whose groups are collapsed in the sidebar; the others are expanded. */
  collapsedComputers: ReadonlySet<string>
  /**
   * The roots of the other computers' projects collapsed in the sidebar, as
   * the window knows them (see `remotePath`); the others are expanded.
   */
  collapsedRemoteProjects: ReadonlySet<string>
  /** Whether the dialog showing the code to pair a computer with is open. */
  pairingOpen: boolean
  /**
   * The Add Computer dialog, while it is open: to add a computer, or with
   * `replacing`, to pair one again.
   */
  adding: { replacing: RemoteComputer | null } | null

  /**
   * Reads the state and which groups are collapsed, and follows the state's
   * changes. Called before the first render, so that the computers' groups
   * show from the start, as they were left.
   */
  initialize(): Promise<void>
  /** Expands or collapses a computer's group in the sidebar, and saves its state. */
  setComputerExpanded(id: string, expanded: boolean): void
  /** Expands or collapses another computer's project in the sidebar, by its root as the window knows it. */
  setRemoteProjectExpanded(root: string, expanded: boolean): void
  setSharing(on: boolean): Promise<void>
  /** Opens the dialog showing a code to pair a computer with. */
  openPairing(): void
  /** Closes it: the code it showed no longer pairs. */
  closePairing(): void
  openAddComputer(replacing?: RemoteComputer): void
  closeAddComputer(): void
  /** Pairs with the computer at an address and adds it, or pairs again the one being replaced. */
  addComputer(address: string, code: string): Promise<AddComputerResult>
  removePairedComputer(id: string): void
  removeComputer(id: string): void
  reconnectComputer(id: string): void
}

export const useRemoteStore = create<RemoteStoreState>((set, get) => ({
  remote: null,
  collapsedComputers: new Set(),
  collapsedRemoteProjects: new Set(),
  pairingOpen: false,
  adding: null,

  async initialize() {
    api.onRemoteStateChanged((remote) => set({ remote }))
    // The code was used: the dialog showing it has done its work.
    api.onComputerPaired((name) => {
      set({ pairingOpen: false })
      toast.success(messages().computers.paired(name))
    })
    const [remote, { collapsedComputers }] = await Promise.all([
      // Hoot opens all the same, without the other computers' groups.
      api.getRemoteState().catch((error: unknown) => {
        console.error('Could not read the other computers:', error)
        return null
      }),
      api.getWindowState(),
    ])
    // Unless a change came first, which is newer.
    set((state) => ({
      remote: state.remote ?? remote,
      collapsedComputers: new Set(collapsedComputers),
    }))
  },

  setComputerExpanded(id, expanded) {
    const { collapsedComputers } = get()
    if (collapsedComputers.has(id) === !expanded) return
    const collapsed = new Set(collapsedComputers)
    if (expanded) collapsed.delete(id)
    else collapsed.add(id)
    set({ collapsedComputers: collapsed })
    api.setComputerExpanded(id, expanded)
  },

  setRemoteProjectExpanded(root, expanded) {
    const { collapsedRemoteProjects } = get()
    if (collapsedRemoteProjects.has(root) === !expanded) return
    const collapsed = new Set(collapsedRemoteProjects)
    if (expanded) collapsed.delete(root)
    else collapsed.add(root)
    set({ collapsedRemoteProjects: collapsed })
  },

  async setSharing(on) {
    await api.setRemoteSharing(on)
  },

  openPairing() {
    set({ pairingOpen: true })
    api.startPairing()
  },

  closePairing() {
    if (!get().pairingOpen) return
    set({ pairingOpen: false })
    api.stopPairing()
  },

  openAddComputer(replacing) {
    set({ adding: { replacing: replacing ?? null } })
  },

  closeAddComputer() {
    set({ adding: null })
  },

  async addComputer(address, code) {
    const replacing = get().adding?.replacing?.id
    const result = await api.addComputer(address, code, replacing)
    if (result.ok) set({ adding: null })
    return result
  },

  removePairedComputer(id) {
    api.removePairedComputer(id)
  },

  removeComputer(id) {
    api.removeComputer(id)
    // Added again, its group and its projects are expanded.
    set((state) => ({
      collapsedComputers: new Set([...state.collapsedComputers].filter((other) => other !== id)),
      collapsedRemoteProjects: new Set(
        [...state.collapsedRemoteProjects].filter(
          (root) => parseRemotePath(root)?.computerId !== id,
        ),
      ),
    }))
  },

  reconnectComputer(id) {
    api.reconnectComputer(id)
  },
}))
