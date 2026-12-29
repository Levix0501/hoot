import path from 'node:path'
import {
  agentModels,
  bareModel,
  catalogModelOf,
  DEEPSEEK_DEFAULT_MODEL,
  deepSeekRoute,
  piEffortsOf,
  providerFormat,
  providerUrl,
  reportedProvider,
  trimUrl,
  type CatalogModel,
  type ModelCatalogs,
  type Provider,
} from '../../shared/providers'

export interface DeepSeekPluginOptions {
  /** Whether this Hoot runs packaged, rather than from its repository. */
  packaged: boolean
  /** The packaged app's folder of resources. */
  resourcesPath: string
  /** The folder of the app: the repository, for a Hoot run from it. */
  appPath: string
  platform?: NodeJS.Platform
}

/**
 * The folder of what Hoot gives DeepSeek Harness: Hoot's plugin and the patch
 * that has the harness load it, in the packaged app's resources, out of its
 * archive, or in the repository, for a Hoot run from it.
 */
export function deepSeekPluginFolder(options: DeepSeekPluginOptions): string {
  const paths = (options.platform ?? process.platform) === 'win32' ? path.win32 : path.posix
  return options.packaged
    ? paths.join(options.resourcesPath, 'deepseek-plugin')
    : paths.join(options.appPath, 'resources', 'deepseek-plugin')
}

/** The patch in that folder, which every session of Hoot's takes. */
export function deepSeekPatch(folder: string): string {
  return path.join(folder, 'cordis.patch.yml')
}

/** The one that has a run of the harness list its models and end (see `readDeepSeekLaunchOptions`). */
export function deepSeekModelsPatch(folder: string): string {
  return path.join(folder, 'models.patch.yml')
}

/** The variable that has DeepSeek Harness act without asking for approval, outside its sandbox too. */
export const DEEPSEEK_YOLO_ENV = { DSH_PERMISSION_MODE: 'danger-full-access' } as const

/**
 * The variable that holds the key of the user's provider. One of Hoot's own:
 * a key the user stored in the harness goes before one in the variable the
 * harness itself reads.
 */
export const DEEPSEEK_KEY_ENV = 'HOOT_PROVIDER_KEY'

/**
 * A change to what DeepSeek Harness is made of, its rows, as its `--patch`
 * takes them, in JSON: rows added, or another configuration for one it has.
 */
export type DeepSeekPatchRow =
  | { insert: { id: string; name: string; config: Record<string, unknown> }[] }
  | { id: string; config: Record<string, unknown> }

/** What the harness takes for a model whose context and answer models.dev does not tell, as Pi does. */
const DEFAULT_CONTEXT = 128_000
const DEFAULT_OUTPUT = 16_384

/** A model of a provider of the user's as the harness takes it, by what models.dev tells of it. */
function modelRow(id: string, listed: CatalogModel | null): Record<string, unknown> {
  const efforts = piEffortsOf(listed)
  return {
    id,
    name: id,
    contextWindow: listed?.context ?? DEFAULT_CONTEXT,
    maxTokens: listed?.output ?? DEFAULT_OUTPUT,
    input: listed?.input?.includes('image') === true ? ['text', 'image'] : ['text'],
    reasoningEfforts:
      efforts.length === 0
        ? false
        : Object.fromEntries(efforts.map((effort) => [effort, effort] as const)),
  }
}

/**
 * What tells a DeepSeek Harness session of the provider of the user's it runs
 * on, its key in a variable (see `DEEPSEEK_KEY_ENV`). DeepSeek's own API the
 * harness has, and is told the key for, to answer and to search the web by;
 * any other goes by the harness's plugin for providers of all kinds, under
 * the name of `deepSeekRoute`, with the models its agents offer (see
 * `agentModels`), and `model`, the one the session runs. Names of
 * conversations, which the harness would have DeepSeek make up, come from
 * the provider too, so that nothing said goes elsewhere. `null` for one the
 * harness cannot run.
 */
export function deepSeekProviderRows(
  provider: Provider,
  catalogs: ModelCatalogs,
  model: string,
): DeepSeekPatchRow[] | null {
  const format = providerFormat(provider, 'deepseek')
  const route = deepSeekRoute(provider)
  if (route === null || format === null) return null
  const baseURL = trimUrl(providerUrl(provider, 'deepseek'))
  if (route !== reportedProvider(provider)) {
    const key = { apiKeyEnv: DEEPSEEK_KEY_ENV }
    return [
      { id: 'llm-deepseek', config: { ...key, baseURL } },
      { id: 'web-search-deepseek', config: { ...key, baseURL: `${baseURL}/v1` } },
      {
        id: 'auxiliary-model',
        config: { candidates: [{ provider: route, model: DEEPSEEK_DEFAULT_MODEL }] },
      },
    ]
  }
  const ids = [...agentModels('deepseek', provider, catalogs), model].map(bareModel)
  const sendsBearer = format === 'anthropic' && provider.keyHeader === 'bearer'
  return [
    {
      insert: [
        {
          id: 'hoot-provider',
          name: '@deepseek-ai/dsh-llm-pi-ai/provider',
          config: {
            provider: route,
            displayName: provider.name,
            apiKeyEnv: DEEPSEEK_KEY_ENV,
            api: format === 'anthropic' ? 'anthropic-messages' : 'openai-responses',
            baseURL,
            ...(sendsBearer && { headers: { authorization: `Bearer ${provider.apiKey}` } }),
            models: [...new Set(ids)].map((id) =>
              modelRow(id, catalogModelOf(catalogs, 'deepseek', provider, id)),
            ),
          },
        },
      ],
    },
    // With no other to go to, they go by the conversation's own model.
    { id: 'auxiliary-model', config: { candidates: [] } },
  ]
}

/**
 * What gives a DeepSeek Harness session the skills Hoot gives agents, each a
 * folder, beside the user's own: another of the harness's own plugin for
 * folders of skills, which looks in those they are in alone.
 */
export function deepSeekSkillRows(skills: readonly string[]): DeepSeekPatchRow[] {
  if (skills.length === 0) return []
  const config = {
    providerName: 'hoot',
    includeDefaultRoots: false,
    customSkillDirs: [...new Set(skills.map((skill) => path.dirname(skill)))],
    watch: false,
  }
  return [{ insert: [{ id: 'hoot-skills', name: '@deepseek-ai/dsh-skill-filesystem', config }] }]
}

/** The file of the patch of a DeepSeek Harness session's own, beside the one of all of them. */
export function deepSeekPatchFilePath(folder: string, sessionId: string): string {
  return path.join(folder, `${sessionId}.deepseek.json`)
}
