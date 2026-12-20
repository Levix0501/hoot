import path from 'node:path'
import {
  agentModels,
  bareModel,
  catalogModelOf,
  PI_THINKING_LEVELS,
  piEffortsOf,
  piProviderName,
  piReportedProvider,
  providerFormat,
  providerUrl,
  trimUrl,
  type CatalogModel,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'

export interface PiExtensionFileOptions {
  /** Whether this Hoot runs packaged, rather than from its repository. */
  packaged: boolean
  /** The packaged app's folder of resources. */
  resourcesPath: string
  /** The folder of the app: the repository, for a Hoot run from it. */
  appPath: string
  platform?: NodeJS.Platform
}

/**
 * The file of the extension Hoot gives Pi, which Pi loads from there, with
 * `-e`: in the packaged app's resources, out of its archive, or in the
 * repository, for a Hoot run from it.
 */
export function piExtensionFile(options: PiExtensionFileOptions): string {
  const paths = (options.platform ?? process.platform) === 'win32' ? path.win32 : path.posix
  return options.packaged
    ? paths.join(options.resourcesPath, 'pi-extension', 'hoot.ts')
    : paths.join(options.appPath, 'resources', 'pi-extension', 'hoot.ts')
}

/** The thinking levels a model can be offered at, as Pi names them: all but `off`. */
const LEVELS = PI_THINKING_LEVELS.filter((level) => level !== 'off')

/** A model of a provider of the user's as Pi takes it from an extension. */
export interface PiModelEntry {
  id: string
  name: string
  /** Whether it thinks, which Pi then offers its thinking levels for. */
  reasoning: boolean
  input: Array<'text' | 'image'>
  /** In dollars for a million tokens; nothing, as Hoot does not know it. */
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number }
  contextWindow: number
  maxTokens: number
  /** For each level, what Pi sends the provider, as it is; `null` for one Pi does not offer. */
  thinkingLevelMap?: Record<string, string | null>
}

/** What Pi takes for a model whose context and answer models.dev does not tell, as for one of its own settings. */
const DEFAULT_CONTEXT = 128_000
const DEFAULT_OUTPUT = 16_384

/**
 * A model of a provider of the user's as Pi takes it from Hoot's extension:
 * the tokens of context it takes and of answer it gives, where models.dev
 * tells them, else what Pi takes for a model it is told nothing of, whether
 * it takes pictures, as models.dev tells, and the thinking levels it takes
 * (see `piEffortsOf`), each sent as it is named, the others not offered; one
 * models.dev lists none for does not think.
 */
export function piModelEntry(id: string, listed: CatalogModel | null): PiModelEntry {
  const efforts = piEffortsOf(listed)
  return {
    id,
    name: id,
    reasoning: efforts.length > 0,
    input: listed?.input?.includes('image') === true ? ['text', 'image'] : ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: listed?.context ?? DEFAULT_CONTEXT,
    maxTokens: listed?.output ?? DEFAULT_OUTPUT,
    ...(efforts.length === 0
      ? {}
      : {
          thinkingLevelMap: Object.fromEntries(
            LEVELS.map((level) => [level, efforts.includes(level) ? level : null]),
          ),
        }),
  }
}

/**
 * A value as Pi takes a provider's key literally: Pi reads `$NAME` in it as
 * a variable of its environment and runs it as a command when it starts
 * with `!`, so each `$` is written `$$`, and a leading `!` as `$!`.
 */
export function piLiteral(value: string): string {
  const escaped = value.replaceAll('$', '$$$$')
  return escaped.startsWith('!') ? `$${escaped}` : escaped
}

/**
 * The provider of the user's a Pi session runs on, as Hoot's extension gives
 * it to Pi (`pi.registerProvider`), from the file the session's
 * HOOT_PI_PROVIDER names.
 */
export interface PiSessionProvider {
  /**
   * The name Pi has it under, which it shows beside its models and picks
   * them by (see `piProviderName`).
   */
  name: string
  /**
   * How Hoot's extension tells Hoot of a model of it picked (see
   * `piReportedProvider`), which names it exactly, whatever it is named.
   */
  reportedAs: string
  config: {
    name: string
    baseUrl: string
    apiKey: string
    api: 'anthropic-messages' | 'openai-responses'
    /** Whether Pi also sends the key as a bearer token, as the provider asks. */
    authHeader?: boolean
    models: PiModelEntry[]
  }
}

/**
 * A provider of the user's as a Pi session runs on it: at its
 * Anthropic-compatible address, else at its Responses one (see
 * `providerFormat`), with its key, at an Anthropic-compatible address also
 * as a bearer token where the provider asks for one, and the models its
 * agents offer (see `agentModels`), and `model`, the one the session runs,
 * each as models.dev tells of it (see `piModelEntry`). `null` for one Pi
 * cannot run.
 */
export function piSessionProvider(
  provider: Provider,
  catalogs: ModelCatalogs,
  model: string,
): PiSessionProvider | null {
  const format = providerFormat(provider, 'pi')
  if (provider.own !== null || format === null) return null
  const ids = [...agentModels('pi', provider, catalogs), model].map(bareModel)
  return {
    name: piProviderName(provider),
    reportedAs: piReportedProvider(provider),
    config: {
      name: provider.name,
      baseUrl: trimUrl(providerUrl(provider, 'pi')),
      apiKey: piLiteral(provider.apiKey),
      api: format === 'anthropic' ? 'anthropic-messages' : 'openai-responses',
      ...(format === 'anthropic' && provider.keyHeader === 'bearer' ? { authHeader: true } : {}),
      models: [...new Set(ids)].map((id) =>
        piModelEntry(id, catalogModelOf(catalogs, 'pi', provider, id)),
      ),
    },
  }
}

/** The file of the provider a Pi session runs on (see `PiSessionProvider`). */
export function piProviderFilePath(folder: string, sessionId: string): string {
  return path.join(folder, `${sessionId}.pi-provider.json`)
}
