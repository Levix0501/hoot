// Helpers for the unit tests of the browser tabs' extensions.
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import type { ApiCaller, ApiMethods, RunningExtension } from './extension-api'
import { readManifest } from './manifest'

export const READER = 'abcdefghijklmnopabcdefghijklmnop'
export const BLOCKER = 'ponmlkjihgfedcbaponmlkjihgfedcba'

/** An extension that runs, with what its manifest has beside its name and version. */
export function runningExtension(manifest: object = {}, id = READER): RunningExtension {
  return {
    id,
    folder: `/extensions/${id}`,
    url: `chrome-extension://${id}/`,
    manifest: readManifest({ manifest_version: 3, name: 'Reader', version: '1', ...manifest })!,
  }
}

/** Calls a method as a page of `extension` does. */
export async function callMethod(
  methods: ApiMethods,
  extension: RunningExtension,
  name: string,
  ...args: unknown[]
): Promise<unknown> {
  const caller: ApiCaller = { extension, url: `${extension.url}popup.html`, page: null }
  return methods[name]!(caller, args)
}

/** The page of a browser tab, as far as the extensions' code uses it. */
export class FakePage extends EventEmitter {
  loading = false
  muted = false
  title = ''

  constructor(
    readonly id: number,
    public url: string,
  ) {
    super()
  }

  readonly getURL = () => this.url
  readonly getTitle = () => this.title
  readonly isLoading = () => this.loading
  readonly isCurrentlyAudible = () => false
  readonly isAudioMuted = () => this.muted
  readonly setAudioMuted = (muted: boolean) => {
    this.muted = muted
  }

  /** The page as Electron has it. */
  get contents(): WebContents {
    return this as unknown as WebContents
  }
}
