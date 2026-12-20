import Conf from 'conf'
import { AUTO_START_OFF, autoStartLimitOf } from '../../shared/auto-start'

interface StoredSettings {
  /** The most issues under way at once that the queue starts by itself to reach; 0 for none. */
  autoStartLimit?: number
}

/**
 * How many issues the Tasks page's queue starts by itself to have under way
 * at once (see shared/auto-start.ts), kept in `settings.json` in the user
 * data directory, beside the sidebar's state, so that it stays as the user
 * set it. Conf reads the file before every change and writes all of it, so
 * the settings do not overwrite each other.
 */
export class AutoStartStore {
  private readonly config: Conf<StoredSettings>
  private current: number

  constructor(directory: string) {
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    // Off until the user picks a limit.
    this.current = autoStartLimitOf(this.config.get('autoStartLimit'))
  }

  get limit(): number {
    return this.current
  }

  /** Records a limit, off for one that is not among those offered, and saves it. */
  setLimit(value: number): void {
    const limit = autoStartLimitOf(value)
    if (limit === this.current) return
    this.current = limit
    try {
      if (limit === AUTO_START_OFF) this.config.delete('autoStartLimit')
      else this.config.set('autoStartLimit', limit)
    } catch (error) {
      // It holds until Hoot quits.
      console.error('Could not save how many tasks start by themselves:', error)
    }
  }
}
