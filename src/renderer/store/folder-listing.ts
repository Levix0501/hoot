import { create } from 'zustand'
import { folderKey, type FolderListing, type PanelFolder } from '../../shared/files'
import { api } from '../lib/api'

/** The files of the folder that was looked at last, for the dialog that opens one of them. */
interface ListingState {
  /** The folder's key (see `folderKey`); `null` before any was looked at. */
  key: string | null
  /** Its files; `null` until they are known. */
  listing: FolderListing | null
}

const useListingStore = create<ListingState>()(() => ({ key: null, listing: null }))

/** The files of a folder, as it was looked at last (see `lookAtFolder`); `null` until they are known. */
export function useFolderListing(folder: PanelFolder): FolderListing | null {
  const key = folderKey(folder)
  return useListingStore((state) => (state.key === key ? state.listing : null))
}

/** How long what was found in a folder is taken as it is, in milliseconds. */
const FRESH_MS = 2_000

/** When the folder was looked at last. */
let lookedAt = 0

/**
 * Looks at which files a folder has now, as the pointer comes to what opens
 * the dialog, so that they are known by when it is pressed, and as the dialog
 * opens. What was found before stays until then.
 */
export function lookAtFolder(folder: PanelFolder): void {
  const key = folderKey(folder)
  if (useListingStore.getState().key !== key) {
    useListingStore.setState({ key, listing: null })
  } else if (Date.now() - lookedAt < FRESH_MS) {
    return
  }
  lookedAt = Date.now()
  const found = (listing: FolderListing) => {
    if (useListingStore.getState().key === key) useListingStore.setState({ listing })
  }
  void api.listFiles(folder).then(found, () => found({ files: [], changed: [] }))
}
