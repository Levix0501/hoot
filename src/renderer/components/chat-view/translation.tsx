import { AiTranslateIcon } from '@hugeicons/core-free-icons'
import { useMemo } from 'react'
import type { Thought } from '../../../shared/chat-view'
import { bareModel } from '../../../shared/providers'
import { getCodingTool, writesIssues } from '../../../shared/tools'
import { useMessages } from '../../lib/messages'
import { isForeign } from '../../lib/text-language'
import { cn } from '../../lib/utils'
import { useChatViews } from '../../store/chat-view-store'
import { useLanguageStore } from '../../store/language-store'
import { showTranslation, translateThought, useTranslation } from '../../store/translations'
import { Icon } from '../icon'
import { Spinner } from '../ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { useChatSession } from './chat-session'

/** A model by its name alone, as `Haiku` or `gpt-6-mini`. */
function modelName(model: string): string {
  const name = bareModel(model).split('/').at(-1)!
  // One of Claude Code's own names for them.
  return /^[a-z]+$/.test(name) ? name[0]!.toUpperCase() + name.slice(1) : name
}

/** A thought as it shows: as the agent wrote it, or as the user had it translated, and by what. */
export function useShownThought(thought: Thought | null): { text: string; by: string | null } {
  const { chatView } = useMessages()
  const { id } = useChatSession()
  const tool = useChatViews((state) => state.views[id]?.tool ?? null)
  const text = thought?.text ?? ''
  const translation = useTranslation(id, text)
  if (translation?.state !== 'there' || !translation.shows || tool === null) {
    return { text, by: null }
  }
  const { model } = translation
  const agent = getCodingTool(tool).label
  const by = model === null ? agent : `${agent} · ${modelName(model)}`
  return { text: translation.text, by: chatView.translation.by(by) }
}

const BUTTON =
  'flex h-full items-center justify-center rounded-[5px] outline-none transition-colors enabled:cursor-pointer hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * What has a thought translated that is in another language than the
 * interface, where its agent can be asked for that, and then shows the one or
 * the other. The button that was clicked is the one that shows the
 * translation, so that it keeps the keyboard.
 */
export function Translate({ thought, className }: { thought: Thought; className?: string }) {
  const { translate, original, translated } = useMessages().chatView.translation
  const { id } = useChatSession()
  const { text } = thought
  const canAsk = useChatViews(({ views: { [id]: view } }) => {
    return view !== undefined && view.tool !== null && writesIssues(view.tool)
  })
  const language = useLanguageStore((state) => state.language)
  const translation = useTranslation(id, text)
  const offers = useMemo(() => isForeign(text, language), [text, language])
  if (!canAsk || !offers || thought.status === 'running') return null
  const isThere = translation?.state === 'there'
  const shows = isThere && translation.shows
  const runs = translation?.state === 'asked'
  const side = (isShown: boolean) =>
    cn(BUTTON, 'px-1.5', isShown && 'bg-background text-foreground shadow-xs dark:bg-input')
  return (
    <span
      className={cn(
        'flex shrink-0 items-center text-[0.6875rem]/4 font-medium text-muted-foreground',
        isThere ? 'h-5.5 rounded-[7px] bg-muted p-0.5' : 'h-6',
        className,
      )}
      role={isThere ? 'group' : undefined}
      aria-label={isThere ? translate : undefined}
      data-testid="chat-translate"
      data-find-ignore=""
    >
      {isThere && (
        <button
          type="button"
          className={side(!shows)}
          aria-pressed={!shows}
          onClick={() => showTranslation(id, text, false)}
        >
          {original}
        </button>
      )}
      <Tooltip disabled={isThere}>
        <TooltipTrigger
          render={
            <button
              type="button"
              className={isThere ? side(shows) : cn(BUTTON, 'w-6 hover:bg-muted')}
              aria-label={isThere ? undefined : translate}
              aria-pressed={isThere ? shows : undefined}
              aria-busy={runs || undefined}
              onClick={() => {
                if (isThere) showTranslation(id, text, true)
                else void translateThought(id, text)
              }}
            />
          }
        >
          {isThere ? (
            translated
          ) : runs ? (
            <Spinner className="size-3.25" />
          ) : (
            <Icon icon={AiTranslateIcon} className="size-3.5" />
          )}
        </TooltipTrigger>
        <TooltipContent>{translate}</TooltipContent>
      </Tooltip>
    </span>
  )
}
