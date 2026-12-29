import { EventEmitter } from 'node:events'
import Conf from 'conf'
import {
  normalizeFontSettings,
  sameFontSettings,
  withFontSettingsChange,
  type FontSettings,
  type FontSettingsChange,
} from '../../shared/fonts'

interface StoredSettings {
  /** The font families and sizes picked last on the settings' Appearance page. */
  fonts?: FontSettings
}

/**
 * The fonts and font sizes picked on the settings' Appearance page, kept in
 * `settings.json` in the user data directory beside the appearance and the
 * language, so that Hoot opens with them. Conf reads the file before every
 * change and writes all of it, so the settings do not overwrite each other.
 */
export class FontStore extends EventEmitter<{ changed: [settings: FontSettings] }> {
  private readonly config: Conf<StoredSettings>
  private current: FontSettings

  constructor(directory: string) {
    super()
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    this.current = normalizeFontSettings(this.config.get('fonts'))
  }

  get settings(): FontSettings {
    return { ...this.current }
  }

  /** Applies a partial update to the font settings, saves them, and reports the change. */
  update(change: FontSettingsChange): void {
    const next = withFontSettingsChange(this.current, change)
    if (sameFontSettings(next, this.current)) return
    this.current = next
    try {
      this.config.set('fonts', next)
    } catch (error) {
      // The chosen fonts still apply until Hoot quits.
      console.error('Could not save the font settings:', error)
    }
    this.emit('changed', { ...next })
  }
}
