// Has a run of DeepSeek Harness write the models it offers to its standard
// output, as JSON (see `ListedProvider`), and end (see models.patch.yml and
// src/main/agents/deepseek.ts). It begins no conversation, which the harness
// would keep.

/** A provider the harness has, with the models it offers there: none where it has no credentials for it. */
interface ListedProvider {
  id: string
  models: {
    id: string
    name: string
    /** The levels it thinks at, lowest first, and the one it thinks at unless told otherwise. */
    efforts: string[]
    defaultEffort: string | null
  }[]
}

/** What the plugin uses of the context the harness gives it. */
interface Context {
  readonly llm: {
    listProviders(): readonly { readonly id: string }[]
    listModels(provider: string): Promise<readonly { readonly id: string; readonly name: string }[]>
    resolveModelInfo(
      provider: string,
      model: string,
    ): Promise<{
      readonly reasoning?: {
        readonly efforts: readonly { readonly id: string }[]
        readonly defaultEffort?: string
      }
    }>
  }
  /** Runs a listener once every plugin has started. */
  readonly appReady: { onReady(listener: () => void): void }
  readonly appExit: (code: number) => void
}

export const name = 'hoot-models'

export const inject = ['llm', 'appReady', 'appExit']

export function apply({ llm, appReady, appExit }: Context): void {
  const list = async (provider: string): Promise<ListedProvider> => {
    const models = await llm.listModels(provider)
    return {
      id: provider,
      models: await Promise.all(
        models.map(async ({ id, name: label }) => {
          const { reasoning } = await llm.resolveModelInfo(provider, id)
          return {
            id,
            name: label,
            efforts: reasoning?.efforts.map((effort) => effort.id) ?? [],
            defaultEffort: reasoning?.defaultEffort ?? null,
          }
        }),
      ),
    }
  }
  appReady.onReady(() => {
    void Promise.allSettled(llm.listProviders().map(({ id }) => list(id))).then((listed) => {
      // One whose models cannot be read leaves the others.
      const providers = listed.flatMap((each) => (each.status === 'fulfilled' ? [each.value] : []))
      process.stdout.write(`${JSON.stringify(providers)}\n`, () => appExit(0))
    })
  })
}
