import Conf from 'conf'

interface StoredSettings {
  /** Whether newer versions of Hoot download by themselves; only `false` is kept. */
  automaticUpdates?: boolean
}

/**
 * Whether newer versions of Hoot download by themselves, which they do until
 * the user turns it off, kept in `settings.json` in the user data directory,
 * beside the sidebar's state. Conf reads the file before every change and
 * writes all of it, so the settings do not overwrite each other.
 */
export class AutomaticUpdatesStore {
  private readonly config: Conf<StoredSettings>
  private current: boolean

  constructor(directory: string) {
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    this.current = this.config.get('automaticUpdates') !== false
  }

  get on(): boolean {
    return this.current
  }

  /** Turns it on or off, and saves it. */
  setOn(on: boolean): void {
    if (on === this.current) return
    this.current = on
    try {
      if (on) this.config.delete('automaticUpdates')
      else this.config.set('automaticUpdates', false)
    } catch (error) {
      // It holds until Hoot quits.
      console.error('Could not save whether updates download by themselves:', error)
    }
  }
}
