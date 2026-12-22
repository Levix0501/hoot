import { create } from 'zustand'
import { folderKey, type FolderListing, type PanelFolder } from '../../shared/files'
import { api } from '../lib/api'
import { sessionAddresses } from './app-store'

/** A page served now, and what serves it: the command that started its server, or the session that showed it. */
export interface ServedPage {
  url: string
  by: string
}

/**
 * What the `+` of a pane offers of its folder besides the sessions that can
 * start: of the one folder it was looked at last.
 */
interface NewTabState {
  /** The folder's key (see `folderKey`); `null` before any was looked at. */
  key: string | null
  /** The folder's files; `null` until they are known. */
  listing: FolderListing | null
  /** The pages the folder's sessions showed that are served now, the one shown last first. */
  pages: readonly ServedPage[]
}

export const useNewTabStore = create<NewTabState>()(() => ({ key: null, listing: null, pages: [] }))

/** How long what was found of a folder is taken as it is, in milliseconds. */
const FRESH_MS = 2_000

/** When the folder was looked at last. */
let lookedAt = 0

/** The most pages asked about at once. */
const MAX_ASKED = 50

/**
 * Looks at what is in a folder and served from it now, as the pointer comes
 * to the `+` of one of its panes, so that it is known by when the `+` is
 * pressed, and as its panel opens. What was found before stays until then.
 */
export function lookAtFolder(folder: PanelFolder): void {
  const key = folderKey(folder)
  if (useNewTabStore.getState().key !== key) {
    useNewTabStore.setState({ key, listing: null, pages: [] })
  } else if (Date.now() - lookedAt < FRESH_MS) {
    return
  }
  lookedAt = Date.now()
  const found = (changes: Partial<NewTabState>) => {
    if (useNewTabStore.getState().key === key) useNewTabStore.setState(changes)
  }
  void api.listFiles(folder).then(
    (listing) => found({ listing }),
    () => found({ listing: { files: [], changed: [] } }),
  )
  const shown = sessionAddresses(key).slice(0, MAX_ASKED)
  if (shown.length === 0) {
    found({ pages: [] })
    return
  }
  void api
    .runningPages(
      folder,
      shown.map(({ url }) => url),
    )
    .then(
      (running) =>
        found({
          pages: running.map(({ url, command }) => ({
            url,
            by: command ?? shown.find((page) => page.url === url)?.session ?? '',
          })),
        }),
      () => undefined,
    )
}
