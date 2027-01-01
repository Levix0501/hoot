import { messages } from './i18n/messages'

/** Tools that run an agent CLI. */
export const CODING_TOOL_IDS = [
  'claude',
  'codex',
  'opencode',
  'antigravity',
  'pi',
  'deepseek',
  'grok',
] as const

export const TOOL_IDS = [...CODING_TOOL_IDS, 'shell'] as const

export type CodingToolId = (typeof CODING_TOOL_IDS)[number]

export type ToolId = (typeof TOOL_IDS)[number]

/**
 * The tools whose agents write issues, name them and answer what Hoot asks:
 * every one but DeepSeek Harness and Grok Build, whose agents work in
 * sessions alone so far.
 */
export type WriterToolId = Exclude<CodingToolId, 'deepseek' | 'grok'>

/** Whether a tool's agents write issues (see `WriterToolId`). */
export function writesIssues(tool: CodingToolId): tool is WriterToolId {
  return tool !== 'deepseek' && tool !== 'grok'
}

export const WRITER_TOOL_IDS: readonly WriterToolId[] = CODING_TOOL_IDS.filter(writesIssues)

export interface CodingToolDefinition {
  id: CodingToolId
  label: string
  /** Command looked up in the login shell PATH. */
  command: string
  /**
   * The npm package the tool comes in, which Hoot can install and update it
   * with; `null` for one that comes in none.
   */
  npmPackage: string | null
  /**
   * Whether Hoot can install any of its versions, not only its latest, and
   * so keep it on one.
   */
  versions: boolean
  /**
   * The oldest version Hoot works with: the first that reports its status
   * over OSC 7501, which its sessions' lights follow (see `program-status.ts`
   * in the renderer). An older one starts no session until it is updated.
   */
  minimumVersion: string
}

export interface ShellToolDefinition {
  id: 'shell'
  label: string
  /** The user's default shell runs instead of a command. */
  command: null
  npmPackage: null
  versions: false
}

export type ToolDefinition = CodingToolDefinition | ShellToolDefinition

export const TOOLS: readonly ToolDefinition[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    command: 'claude',
    npmPackage: '@anthropic-ai/claude-code',
    versions: true,
    minimumVersion: '2.1.295',
  },
  {
    id: 'codex',
    label: 'Codex',
    command: 'codex',
    npmPackage: '@openai/codex',
    versions: true,
    minimumVersion: '0.163.0',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    command: 'opencode',
    npmPackage: '@opencode/cli',
    versions: true,
    minimumVersion: '2.1.0',
  },
  {
    // Only its latest version can be installed: its installer and its own
    // `agy update` take no other. Hoot runs it over the Agent Client Protocol
    // (`agy acp`, see src/acp); 1.5.1 is the first version whose ACP server
    // offers all of the account's models to every client.
    id: 'antigravity',
    label: 'Antigravity CLI',
    command: 'agy',
    npmPackage: null,
    versions: false,
    minimumVersion: '1.5.1',
  },
  {
    // Its official installer installs its latest version alone, and its own
    // `pi update` takes no other; npm installs any of them.
    id: 'pi',
    label: 'Pi',
    command: 'pi',
    npmPackage: '@earendil-works/pi-coding-agent',
    versions: true,
    minimumVersion: '1.1.0',
  },
  {
    // It has no terminal of its own: Hoot's program for the Agent Client
    // Protocol runs it (see src/acp), and shows it. This is the first version
    // that program was made for.
    id: 'deepseek',
    label: 'DeepSeek Harness',
    command: 'dsh',
    npmPackage: '@deepseek-ai/dsh',
    versions: true,
    minimumVersion: '0.4.0-rc.1',
  },
  {
    // It has no terminal of its own that Hoot uses: Hoot's program for the
    // Agent Client Protocol runs its `agent stdio` and shows it (see src/acp).
    // 1.0.92 is the first version Hoot works with.
    id: 'grok',
    label: 'Grok Build',
    command: 'grok',
    npmPackage: '@xai-official/grok',
    versions: true,
    minimumVersion: '1.0.92',
  },
  {
    id: 'shell',
    // A word of the interface, where the others are products' names.
    get label() {
      return messages().sessions.terminal
    },
    command: null,
    npmPackage: null,
    versions: false,
  },
]

export function getTool(id: ToolId): ToolDefinition {
  const tool = TOOLS.find((candidate) => candidate.id === id)
  if (!tool) throw new Error(`Unknown tool: ${id}`)
  return tool
}

/**
 * The coding tools, which run an agent: Claude Code, Codex, OpenCode,
 * Antigravity CLI, Pi, DeepSeek Harness and Grok Build, in this order.
 */
export const CODING_TOOLS: readonly CodingToolDefinition[] = TOOLS.filter(
  (tool): tool is CodingToolDefinition => tool.command !== null,
)

export function getCodingTool(id: CodingToolId): CodingToolDefinition {
  const tool = CODING_TOOLS.find((candidate) => candidate.id === id)
  if (!tool) throw new Error(`Unknown coding tool: ${id}`)
  return tool
}
