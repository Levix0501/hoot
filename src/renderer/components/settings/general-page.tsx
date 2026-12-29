import { useId } from 'react'
import { isLanguageChoice, LANGUAGE_CHOICES, LANGUAGE_NAMES } from '../../../shared/i18n/languages'
import { useMessages } from '../../lib/messages'
import { useLanguageStore } from '../../store/language-store'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select'
import { SettingsCard, SettingsColumn, SettingsRow } from './settings-column'

/**
 * The picker of the language Hoot shows in: the system's, or one of its own,
 * each under its own name, for whoever cannot read the one it shows in.
 */
function LanguagePicker({ labelledBy }: { labelledBy: string }) {
  const t = useMessages()
  const choice = useLanguageStore((state) => state.choice)
  const pick = useLanguageStore((state) => state.pick)
  const options = LANGUAGE_CHOICES.map((value) => ({
    value,
    label: value === 'system' ? t.settings.general.systemLanguage : LANGUAGE_NAMES[value],
  }))
  return (
    <Select
      items={options}
      value={choice}
      onValueChange={(value) => {
        if (isLanguageChoice(value)) pick(value)
      }}
    >
      <SelectTrigger className="w-full" aria-labelledby={labelledBy} data-testid="language">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map(({ value, label }) => (
            <SelectItem key={value} value={value} data-testid={`language-option-${value}`}>
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/** The settings' General page, the first of them: the language Hoot shows in. */
export function GeneralPage() {
  const t = useMessages()
  const language = useId()
  return (
    <SettingsColumn title={t.settings.nav.general} testId="general-page">
      <SettingsCard>
        <SettingsRow label={t.settings.general.language} labelId={language}>
          <LanguagePicker labelledBy={language} />
        </SettingsRow>
      </SettingsCard>
    </SettingsColumn>
  )
}
