import type { AgentLaunchOptions, AgentModelOption } from '../../shared/agents'
import { DEEPSEEK_SERVER_ARGUMENTS } from '../../shared/launch-command'
import { DEEPSEEK_DEFAULT_MODEL, deepSeekOwnModel } from '../../shared/providers'
import type { Env } from '../env/env'
import { commandProgram } from '../tools/command-program'
import { runCommand, type CommandResult } from './processes'

/** How long DeepSeek Harness may take to list its models, which it may ask DeepSeek for. */
const MODELS_TIMEOUT_MS = 30_000

/** Where DeepSeek Harness's own configuration sets what sessions start with. */
const CONFIGURATION = 'cordis.patch.yml'

/** A provider of DeepSeek Harness's, with the models it offers there (see resources/deepseek-plugin/models.ts). */
interface ListedProvider {
  id: string
  models: { id: string; name: string; efforts: string[]; defaultEffort: string | null }[]
}

/** What a run of DeepSeek Harness wrote of its models; `null` where it told of none. */
function listedProviders(output: string): ListedProvider[] | null {
  try {
    const listed: unknown = JSON.parse(output)
    return Array.isArray(listed) ? (listed as ListedProvider[]) : null
  } catch {
    return null
  }
}

/**
 * The models DeepSeek Harness offers by itself, those of the DeepSeek
 * account it is signed in to or has a key of, as Hoot's plugin has a run of
 * it list them (see `deepSeekModelsPatch`), and the effort level they start
 * at. It lists none while it has no credentials, which Hoot shows as signed
 * out. A model it reaches both by the account and by a key is one choice.
 */
export async function readDeepSeekLaunchOptions(options: {
  command: string
  env: Env
  home: string
  /** The patch that has the harness list its models. */
  patch: string
  platform?: NodeJS.Platform
  run?: (
    spec: { file: string; args: string[]; env: Env; cwd: string },
    timeoutMs: number,
  ) => Promise<CommandResult>
}): Promise<AgentLaunchOptions> {
  const none: AgentLaunchOptions = {
    models: [],
    defaultEfforts: [],
    defaultModel: null,
    defaultEffort: null,
    signedOut: false,
  }
  const platform = options.platform ?? process.platform
  const program = await commandProgram(options.command, options.env, platform).catch(() => null)
  if (program === null) return none
  const run = options.run ?? runCommand
  const result = await run(
    {
      file: program.file,
      args: [...program.args, ...DEEPSEEK_SERVER_ARGUMENTS, '--patch', options.patch],
      env: options.env,
      cwd: options.home,
    },
    MODELS_TIMEOUT_MS,
  ).catch(() => null)
  const providers = result === null ? null : listedProviders(result.stdout)
  if (providers === null) return none
  const models = new Map<string, AgentModelOption & { defaultEffort: string | null }>()
  for (const provider of providers) {
    for (const { id, name, efforts, defaultEffort } of provider.models) {
      const value = deepSeekOwnModel(provider.id, id)
      if (!models.has(value)) models.set(value, { value, label: name, efforts, defaultEffort })
    }
  }
  if (models.size === 0) return { ...none, signedOut: true }
  const starts = models.get(DEEPSEEK_DEFAULT_MODEL)
  const effort = starts?.defaultEffort ?? null
  return {
    ...none,
    models: [...models.values()].map(({ value, label, efforts }) => ({ value, label, efforts })),
    defaultEfforts: starts?.efforts ?? [],
    defaultModel: { value: DEEPSEEK_DEFAULT_MODEL, source: CONFIGURATION },
    defaultEffort: effort === null ? null : { value: effort, source: CONFIGURATION },
  }
}
