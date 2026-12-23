import { EventEmitter } from 'node:events'
import Conf from 'conf'
import {
  DEFAULT_LANGUAGE_CHOICE,
  isLanguageChoice,
  languageFor,
  type LanguageChoice,
  type LanguageState,
} from '../../shared/i18n/languages'

interface StoredSettings {
  /** The language picked last; the system's until one is picked. */
  language?: LanguageChoice
}

/**
 * The language picked on the settings' Appearance page, kept in
 * `settings.json` in the user data directory as the appearance is (see
 * `AppearanceStore`), so that Hoot opens in it.
 */
export class LanguageStore extends EventEmitter<{ changed: [state: LanguageState] }> {
  private readonly config: Conf<StoredSettings>
  private current: LanguageState

  /** `preferred` reads the languages the system is set to, the most preferred first. */
  constructor(
    directory: string,
    private readonly preferred: () => readonly string[],
  ) {
    super()
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    const stored: unknown = this.config.get('language')
    this.current = this.stateFor(isLanguageChoice(stored) ? stored : DEFAULT_LANGUAGE_CHOICE)
  }

  /** The language picked, and the one it puts Hoot in, which stays until another is picked. */
  get state(): LanguageState {
    return this.current
  }

  /** Records the language picked and saves it. */
  select(choice: LanguageChoice): void {
    if (choice === this.current.choice) return
    this.current = this.stateFor(choice)
    try {
      this.config.set('language', choice)
    } catch (error) {
      // The language still applies until Hoot quits.
      console.error('Could not save the language:', error)
    }
    this.emit('changed', this.current)
  }

  private stateFor(choice: LanguageChoice): LanguageState {
    return { choice, language: languageFor(choice, this.preferred()) }
  }
}
