import { EventEmitter } from 'node:events'
import Conf from 'conf'
import { defaultLaunchSettings, type LaunchSettings } from '../../shared/launch-settings'
import { CODING_TOOL_IDS, type CodingToolId } from '../../shared/tools'
import type { EarlierAgentOrder } from '../providers/provider-service'

interface StoredSettings {
  /** What the Agents page keeps; absent until a setting is changed. */
  launchSettings?: unknown
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function readSettings(value: unknown): LaunchSettings {
  const fallback = defaultLaunchSettings()
  const yoloMode = recordOf(value)?.yoloMode
  return { yoloMode: typeof yoloMode === 'boolean' ? yoloMode : fallback.yoloMode }
}

/** The harnesses as an earlier Hoot stored them, each once: those it does not name after the others. */
function harnessOrderOf(value: unknown): CodingToolId[] {
  const stored = Array.isArray(value)
    ? value.flatMap((entry) => CODING_TOOL_IDS.find((id) => id === entry) ?? [])
    : []
  return [...new Set([...stored, ...CODING_TOOL_IDS])]
}

/** What an earlier Hoot kept in place of an order of the agents; `null` when it kept nothing. */
function readEarlierOrder(value: unknown): EarlierAgentOrder | null {
  const stored = recordOf(value)
  if (stored === null || (!('defaultAgentId' in stored) && !('harnessOrder' in stored))) return null
  const { defaultAgentId, harnessOrder } = stored
  return {
    defaultAgent: typeof defaultAgentId === 'string' ? defaultAgentId : null,
    harnessOrder: harnessOrderOf(harnessOrder),
  }
}

/**
 * The YOLO mode switch, kept in `settings.json` in the user data directory.
 * Sessions read it when they start, so a change to it applies to the next
 * session and never to a running one. What an earlier Hoot kept in place of an
 * order of the agents, the default agent and the order of the harnesses, stays
 * until the agents have their order from it. The rest of what earlier versions
 * kept, such as permission levels, is ignored.
 */
export class LaunchSettingsStore extends EventEmitter<{ changed: [LaunchSettings] }> {
  private readonly config: Conf<StoredSettings>
  private settings: LaunchSettings
  private earlier: EarlierAgentOrder | null

  constructor(directory: string) {
    super()
    this.config = new Conf<StoredSettings>({
      cwd: directory,
      configName: 'settings',
      clearInvalidConfig: true,
    })
    const stored = this.config.get('launchSettings')
    this.settings = readSettings(stored)
    this.earlier = readEarlierOrder(stored)
  }

  all(): LaunchSettings {
    return this.settings
  }

  /** Turns YOLO mode on or off, for the sessions that start from now on. */
  setYoloMode(on: boolean): void {
    if (this.settings.yoloMode === on) return
    this.settings = { ...this.settings, yoloMode: on }
    this.save()
    this.emit('changed', this.all())
  }

  /** What an earlier Hoot kept in place of an order of the agents, until it is dropped. */
  earlierOrder(): EarlierAgentOrder | null {
    return this.earlier
  }

  dropEarlierOrder(): void {
    if (this.earlier === null) return
    this.earlier = null
    this.save()
  }

  private save(): void {
    try {
      this.config.set('launchSettings', {
        ...(this.earlier !== null && {
          defaultAgentId: this.earlier.defaultAgent,
          harnessOrder: this.earlier.harnessOrder,
        }),
        yoloMode: this.settings.yoloMode,
      })
    } catch (error) {
      // The change still applies until Hoot quits.
      console.error('Could not save the launch settings:', error)
    }
  }
}
