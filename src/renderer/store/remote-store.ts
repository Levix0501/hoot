import { create } from 'zustand'
import { messages } from '../../shared/i18n/messages'
import type { AddComputerResult, RemoteComputer, RemoteState } from '../../shared/remote'
import { api } from '../lib/api'
import { toast } from '../lib/toast'

interface RemoteStoreState {
  /** This computer's sharing, the computers paired with it and the ones it connects to, once read. */
  remote: RemoteState | null
  /** Whether the dialog showing the code to pair a device with is open. */
  pairingOpen: boolean
  /** The pairing code whose link was copied last. */
  copiedCode: string | null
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
  /** Opens the dialog showing a code to pair a device with, which it lets connect; or shows a new one. */
  openPairing(): Promise<void>
  /** Copies the link that pairs with the code shown. */
  copyPairingLink(): void
  /** Closes it: the code it showed no longer pairs, unless its link was copied. */
  closePairing(): void
  openAddComputer(replacing?: RemoteComputer): void
  closeAddComputer(): void
  /** Pairs with the computer at an address and adds it, or pairs again the one being replaced. */
  addComputer(address: string, code: string): Promise<AddComputerResult>
  /** The same, by the link the computer gives. */
  addComputerByLink(link: string): Promise<AddComputerResult>
  removePairedComputer(id: string): void
  removeComputer(id: string): void
  reconnectComputer(id: string): void
}

/** The code that pairs a device with this computer now, and its link. */
function shownPairing(remote: RemoteState | null) {
  const pairing = remote?.sharing.pairing ?? null
  return pairing === 'locked' ? null : pairing
}

export const useRemoteStore = create<RemoteStoreState>((set, get) => ({
  remote: null,
  pairingOpen: false,
  copiedCode: null,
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

  async openPairing() {
    set({ pairingOpen: true })
    if (get().remote?.sharing.status !== 'listening') await api.setRemoteSharing(true)
    // Unless it was closed meanwhile.
    if (get().pairingOpen) api.startPairing()
  },

  copyPairingLink() {
    const pairing = shownPairing(get().remote)
    if (pairing === null || pairing.link === null) return
    api.writeClipboardText(pairing.link)
    set({ copiedCode: pairing.code })
  },

  closePairing() {
    const { pairingOpen, remote, copiedCode } = get()
    if (!pairingOpen) return
    const pairing = shownPairing(remote)
    set({ pairingOpen: false })
    api.stopPairing(pairing !== null && pairing.code === copiedCode)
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

  async addComputerByLink(link) {
    const replacing = get().adding?.replacing?.id
    const result = await api.addComputerByLink(link, replacing)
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
