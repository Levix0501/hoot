/** How an agent starts the sessions Hoot opens with it. */
export interface AgentLaunchSettings {
  /** Whether the agent appears in the new session menu. */
  enabled: boolean
  /** The model a session starts with; `null` for the agent's own default. */
  model: string | null
  /** The effort level a session starts with; `null` for the agent's own default. */
  effort: string | null
  /** Arguments added to the end of a session's own arguments, in order. */
  extraArgs: string[]
}

/** What the Agents page keeps besides the agents themselves: the YOLO mode switch. */
export interface LaunchSettings {
  /** Whether each agent gets the arguments that make it act without asking. */
  yoloMode: boolean
}

/** The settings an agent starts with until the user changes one. */
export function defaultAgentLaunchSettings(): AgentLaunchSettings {
  return { enabled: true, model: null, effort: null, extraArgs: [] }
}

/** The settings Hoot starts with: YOLO mode on. */
export function defaultLaunchSettings(): LaunchSettings {
  return { yoloMode: true }
}

/** The settings with YOLO mode on or off, or `null` while the settings are not known. */
export function withYoloMode(settings: LaunchSettings | null, on: boolean): LaunchSettings | null {
  return settings === null ? null : { ...settings, yoloMode: on }
}
