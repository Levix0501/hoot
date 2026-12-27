import { create } from 'zustand'
import { messages } from '../../shared/i18n/messages'
import type { AddComputerResult, RemoteComputer, RemoteState } from '../../shared/remote'
import { api } from '../lib/api'
import { toast } from '../lib/toast'

interface RemoteStoreState {
  /** This computer's sharing, the computers paired with it and the ones it connects to, once read. */
  remote: RemoteState | null
  /** Whether the dialog showing the code to pair a computer with is open. */
  pairingOpen: boolean
  /**
   * The Add Computer dialog, while it is open: to add a computer, or with
   * `replacing`, to pair one again.
   */
  adding: { replacing: RemoteComputer | null } | null

  /**
   * Reads the state and follows its changes. Called before the first render,
   * so that the computers' projects show from the start.
   */
  initialize(): Promise<void>
  setSharing(on: boolean): Promise<void>
  /** Sets this computer's relay by its address, `''` for none. Says whether it is one. */
  setRelay(address: string): Promise<boolean>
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
  pairingOpen: false,
  adding: null,

  async initialize() {
    api.onRemoteStateChanged((remote) => set({ remote }))
    // The code was used: the dialog showing it has done its work.
    api.onComputerPaired((name) => {
      set({ pairingOpen: false })
      toast.success(messages().computers.paired(name))
    })
    // Hoot opens all the same, without the other computers' projects.
    const remote = await api.getRemoteState().catch((error: unknown) => {
      console.error('Could not read the other computers:', error)
      return null
    })
    // Unless a change came first, which is newer.
    set((state) => ({ remote: state.remote ?? remote }))
  },

  async setSharing(on) {
    await api.setRemoteSharing(on)
  },

  setRelay(address) {
    return api.setRelay(address)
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
  },

  reconnectComputer(id) {
    api.reconnectComputer(id)
  },
}))
