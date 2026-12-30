import { agentsMayBrowse, BROWSER_SKILL } from '../../../shared/browser'
import { useMessages } from '../../lib/messages'
import { useBuiltins } from '../../store/builtins-store'
import { turnExtension } from '../../store/extension-store'
import { ExtensionIcon, useExtensions } from '../browser/extension-list'
import {
  SettingsCard,
  SettingsColumn,
  SettingsItem,
  SettingsSection,
  SettingsSwitch,
} from './settings-column'

/**
 * Whether agents may use the browser tabs: the skill that tells of hoot's
 * browser commands, which the Skills page has too, is installed or not.
 */
function AgentsSwitch() {
  const t = useMessages()
  const builtins = useBuiltins((state) => state.builtins)
  const setSkillInstalled = useBuiltins((state) => state.setSkillInstalled)
  return (
    <SettingsCard>
      <SettingsSwitch
        checked={builtins !== null && agentsMayBrowse(builtins)}
        onCheckedChange={(allowed) => setSkillInstalled(BROWSER_SKILL, allowed)}
        testId="browser-allow-agents"
      >
        {t.settings.browser.allowAgents}
      </SettingsSwitch>
    </SettingsCard>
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
    <SettingsSection title={t.browser.extensions.title} testId="browser-extensions-group">
      <SettingsCard>
        {extensions.map((extension) => (
          <SettingsSwitch
            key={extension.id}
            checked={extension.on}
            onCheckedChange={(on) => void turnExtension(extension, on)}
            testId="extension-switch"
            data-extension-id={extension.id}
          >
            <ExtensionIcon icon={extension.icon} className="size-5" />
            <span className="min-w-0 truncate">{extension.name}</span>
          </SettingsSwitch>
        ))}
        {extensions.every(({ own }) => own) && (
          <SettingsItem>
            <span className="font-normal text-muted-foreground">{t.browser.extensions.none}</span>
          </SettingsItem>
        )}
      </SettingsCard>
    </SettingsSection>
  )
}

/** The settings' Browser page: whether agents may use the browser tabs, and the extensions these run. */
export function BrowserPage() {
  const t = useMessages()
  return (
    <SettingsColumn title={t.settings.nav.browser} testId="browser-settings">
      <AgentsSwitch />
      <ExtensionsGroup />
    </SettingsColumn>
  )
}
