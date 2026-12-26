import type { PowerSaveBlocker } from 'electron'
import Conf from 'conf'

interface StoredSettings {
  /** Whether the computer stays awake for the scheduled tasks. */
  keepAwake?: boolean
}

/**
 * Keeps this computer from going to sleep by itself, when it would miss a run
 * of a scheduled task, once the user has it so: while Hoot runs and any task
 * has a schedule to follow. The display turns off as ever. The choice is kept
 * in `settings.json` in the user data directory, beside the other settings;
 * Conf reads the file before every change and writes all of it, so the
 * settings do not overwrite each other.
 */
export class KeepAwake {
  private readonly config: Conf<StoredSettings>
  private current: boolean
  /** What holds the computer awake, by the id Electron gave it; `null` while nothing does. */
  private held: number | null = null

  constructor(
    directory: string,
    private readonly options: {
      power: Pick<PowerSaveBlocker, 'start' | 'stop'>
      /** Whether any task here runs by itself, as things are. */
      needed(): boolean
    },
  ) {
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    // Off until the user turns it on.
    this.current = this.config.get('keepAwake') === true
  }

  get on(): boolean {
    return this.current
  }

  turn(on: boolean): void {
    if (on !== this.current) {
      this.current = on
      try {
        if (on) this.config.set('keepAwake', true)
        else this.config.delete('keepAwake')
      } catch (error) {
        // It holds until Hoot quits.
        console.error('Could not save whether the computer stays awake:', error)
      }
    }
    this.update()
  }

  /** Holds the computer awake, or no longer, as the tasks are now. */
  update(): void {
    const hold = this.current && this.options.needed()
    if (hold === (this.held !== null)) return
    if (this.held === null) this.held = this.options.power.start('prevent-app-suspension')
    else {
      this.options.power.stop(this.held)
      this.held = null
    }
  }
}
