import { useId } from 'react'
import { APPEARANCES, isAppearance } from '../../../shared/appearance'
import { isLanguageChoice, LANGUAGE_CHOICES, LANGUAGE_NAMES } from '../../../shared/i18n/languages'
import { api } from '../../lib/api'
import { useMessages } from '../../lib/messages'
import { useAppStore } from '../../store/app-store'
import { useLanguageStore } from '../../store/language-store'
import { Label } from '../ui/label'
import { RadioGroup, RadioGroupItem } from '../ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { ThemePreview } from './theme-preview'

/**
 * The cards of the appearances, in a row. Picking one, by clicking it or with
 * the arrow keys once it has the keyboard focus, applies it at once.
 */
function ThemeCards({ labelledBy }: { labelledBy: string }) {
  const t = useMessages()
  const appearance = useAppStore((state) => state.appearance)
  const setAppearance = useAppStore((state) => state.setAppearance)
  const picked = APPEARANCES.indexOf(appearance)
  return (
    <RadioGroup
      value={appearance}
      onValueChange={(value) => {
        if (isAppearance(value)) setAppearance(value)
      }}
      // The arrow keys stop at either end of the row instead of going round.
      onKeyDown={(event) => {
        const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown'
        const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        if ((forward && picked === APPEARANCES.length - 1) || (backward && picked === 0)) {
          event.preventDefault()
          event.preventBaseUIHandler()
        }
      }}
      aria-labelledby={labelledBy}
      className="grid-cols-3 gap-3"
      data-testid="theme-cards"
    >
      {APPEARANCES.map((value) => (
        // The choice cards of shadcn's fields: the card shows the radio's focus.
        <Label
          key={value}
          className="group/field-label cursor-pointer flex-col items-stretch gap-2.5 rounded-xl p-1.5 pb-2 ring-primary outline-ring has-data-checked:ring-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
          data-testid={`theme-card-${value}`}
          data-selected={value === appearance}
        >
          <ThemePreview appearance={value} />
          <span className="flex min-w-0 items-center gap-2 px-1">
            <RadioGroupItem value={value} />
            <span className="truncate">{t.settings.appearance.themes[value]}</span>
          </span>
        </Label>
      ))}
    </RadioGroup>
  )
}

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
    label: value === 'system' ? t.settings.appearance.systemLanguage : LANGUAGE_NAMES[value],
  }))
  return (
    <Select
      items={options}
      value={choice}
      onValueChange={(value) => {
        if (isLanguageChoice(value)) pick(value)
      }}
    >
      <SelectTrigger className="min-w-40" aria-labelledby={labelledBy} data-testid="language">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end">
        {options.map(({ value, label }) => (
          <SelectItem key={value} value={value} data-testid={`language-option-${value}`}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** The settings' Appearance page, which picks the appearance and the language Hoot shows in. */
export function AppearancePage() {
  const t = useMessages()
  const themeHeading = useId()
  const languageHeading = useId()
  return (
    <div className="flex min-w-0 flex-1 flex-col bg-background" data-testid="appearance-page">
      {/* The page's part of the window's top row, which drags the window. */}
      <div className="h-11.5 shrink-0 [app-region:drag]" />
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 pt-2 pb-10">
          <h1 className="text-2xl font-semibold tracking-tight">{t.settings.nav.appearance}</h1>
          <section className="flex flex-col gap-4" aria-labelledby={themeHeading}>
            <div className="flex flex-col gap-1">
              <h2 id={themeHeading} className="text-base font-medium">
                {t.settings.appearance.theme}
              </h2>
              <p className="text-sm text-muted-foreground">
                {t.settings.appearance.themeNote(api.platform === 'win32' ? 'Windows' : 'macOS')}
              </p>
            </div>
            <ThemeCards labelledBy={themeHeading} />
          </section>
          <section
            className="flex items-center justify-between gap-4"
            aria-labelledby={languageHeading}
          >
            <h2 id={languageHeading} className="text-base font-medium">
              {t.settings.appearance.language}
            </h2>
            <LanguagePicker labelledBy={languageHeading} />
          </section>
        </div>
      </div>
    </div>
  )
}
