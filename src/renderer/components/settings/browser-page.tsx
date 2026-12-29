import { agentsMayBrowse, BROWSER_SKILL } from '../../../shared/browser'
import { useMessages } from '../../lib/messages'
import { useBuiltins } from '../../store/builtins-store'
import { turnExtension } from '../../store/extension-store'
import { ExtensionIcon, useExtensions } from '../browser/extension-list'
import { Switch } from '../ui/switch'
import { Group } from './group'

const ROW = 'flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm'

/**
 * Whether agents may use the browser tabs: the skill that tells of hoot's
 * browser commands, which the Skills page has too, is installed or not.
 */
function AgentsSwitch() {
  const t = useMessages()
  const builtins = useBuiltins((state) => state.builtins)
  const setSkillInstalled = useBuiltins((state) => state.setSkillInstalled)
  return (
    <div className="rounded-xl border">
      <label className={`${ROW} cursor-pointer`}>
        <span className="min-w-0 flex-1">{t.settings.browser.allowAgents}</span>
        <Switch
          checked={builtins !== null && agentsMayBrowse(builtins)}
          onCheckedChange={(allowed) => setSkillInstalled(BROWSER_SKILL, allowed)}
          data-testid="browser-allow-agents"
        />
      </label>
    </div>
  )
}

/**
 * The extensions there are, those that come with Hoot and those the user has
 * in Chrome, each with a switch that turns it on or off in browser tabs.
 */
function ExtensionsGroup() {
  const t = useMessages()
  const extensions = useExtensions()
  if (extensions === null) return null
  return (
    <Group title={t.browser.extensions.title} testId="browser-extensions-group">
      {extensions.map((extension) => (
        <label key={extension.id} className={`${ROW} cursor-pointer`}>
          <ExtensionIcon icon={extension.icon} className="size-5" />
          <span className="min-w-0 flex-1 truncate">{extension.name}</span>
          <Switch
            checked={extension.on}
            onCheckedChange={(on) => void turnExtension(extension, on)}
            data-testid="extension-switch"
            data-extension-id={extension.id}
          />
        </label>
      ))}
      {extensions.every(({ own }) => own) && (
        <p className={`${ROW} text-muted-foreground`}>{t.browser.extensions.none}</p>
      )}
    </Group>
  )
}

/** The settings' Browser page: whether agents may use the browser tabs, and the extensions these run. */
export function BrowserPage() {
  const t = useMessages()
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="browser-settings">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.browser}</h1>
          <AgentsSwitch />
          <ExtensionsGroup />
        </div>
      </div>
    </div>
  )
}
