import Conf from 'conf'

interface StoredSettings {
  /** Whether the user quit Hoot after it told them that sessions keep running in the background. */
  backgroundSessionsNoticeShown?: boolean
}

/**
 * Whether Hoot has told the user, as they quit it while sessions ran, that
 * the sessions keep running in the background; it tells them once. Kept in
 * `settings.json` in the user data directory, beside the other settings;
 * Conf reads the file before every change and writes all of it, so the
 * settings do not overwrite each other.
 */
export class BackgroundNoticeStore {
  private readonly config: Conf<StoredSettings>
  private current: boolean

  constructor(directory: string) {
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    this.current = this.config.get('backgroundSessionsNoticeShown') === true
  }

  get shown(): boolean {
    return this.current
  }

  markShown(): void {
    if (this.current) return
    this.current = true
    try {
      this.config.set('backgroundSessionsNoticeShown', true)
    } catch (error) {
      // Hoot tells the user again the next time it runs.
      console.error('Could not save that the background sessions notice was shown:', error)
    }
  }
}
