import Conf from 'conf'

/** What Hoot keeps of an extension beside what the extension keeps itself. */
interface StoredData {
  /** The version that ran last. */
  version?: string
  /** What it has in `chrome.storage.sync`, each value as JSON. */
  sync?: Record<string, string>
  /** The items it adds to the pages' menu. */
  menus?: unknown[]
  /** What it set, on every tab, of what a press on its button does. */
  button?: { popup?: string; enabled?: boolean }
}

/**
 * What Hoot keeps of each extension, in a file named by its id beside its
 * copy: the file stays when the extension is turned off, so that it goes on
 * as it was when it is turned on again.
 */
export class ExtensionData {
  private readonly files = new Map<string, { config: Conf<StoredData>; data: StoredData }>()

  constructor(private readonly folder: string) {}

  private file(id: string): { config: Conf<StoredData>; data: StoredData } {
    let file = this.files.get(id)
    if (file === undefined) {
      const config = new Conf<StoredData>({
        cwd: this.folder,
        configName: id,
        clearInvalidConfig: true,
      })
      file = { config, data: config.store }
      this.files.set(id, file)
    }
    return file
  }

  get<Key extends keyof StoredData>(id: string, key: Key): StoredData[Key] {
    return this.file(id).data[key]
  }

  set(id: string, changes: Partial<StoredData>): void {
    const { config, data } = this.file(id)
    Object.assign(data, changes)
    try {
      config.set(changes)
    } catch (error) {
      // It still applies until Hoot quits.
      console.error(`Could not save what the extension ${id} keeps:`, error)
    }
  }
}
