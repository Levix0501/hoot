import {
  ArrowDown01Icon,
  MagicWand01Icon,
  PencilEdit02Icon,
  Shield01Icon,
  ZapIcon,
} from '@hugeicons/core-free-icons'
import type { IconSvgElement } from '@hugeicons/react'
import { useImperativeHandle, useState, type KeyboardEvent, type Ref, type RefObject } from 'react'
import type { AskCard, PlanMode } from '../../../shared/chat-view'
import { useMessages } from '../../lib/messages'
import { isSubmitKey } from '../../lib/shortcuts'
import {
  chatField,
  planDraft,
  sendChatMessage,
  setChatDraft,
  useChatViews,
} from '../../store/chat-view-store'
import { Icon } from '../icon'
import { SubmitKeys } from '../submit-hint'
import { Button } from '../ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'
import { Kbd } from '../ui/kbd'
import { Textarea } from '../ui/textarea'
import { useChatSession } from './chat-session'
import { useStrayClicks, type AskAnswer } from './choices'
import { composes } from './composer'

/** What the user is asked about a plan. */
export interface PlanAsk {
  card: Extract<AskCard, { kind: 'plan' }>
  /** The modes to pick from, as the agent's terminal has them, where that is known (see `ChatViewContent.offered`). */
  modes: readonly PlanMode[]
  /** Has the answer given from the keyboard. */
  answers: RefObject<AskAnswer | null>
  onAnswer: (allow: boolean, mode?: PlanMode) => void
  /** Takes in the plan as the user edited it. */
  onEdit: (text: string) => void
}

export const MODE_ICONS: Readonly<Record<PlanMode, IconSvgElement>> = {
  default: Shield01Icon,
  acceptEdits: PencilEdit02Icon,
  auto: MagicWand01Icon,
  bypassPermissions: ZapIcon,
}

/** What the permission modes are called. */
export function useModeNames(): Readonly<Record<PlanMode | 'plan', string>> {
  const { chatView, settings } = useMessages()
  return { ...chatView.modes, bypassPermissions: settings.agents.yolo }
}

/** What the agent may do without asking as it goes by the plan, with what each mode means as the user picks one. */
function ModePicker({
  modes,
  mode,
  onPick,
}: {
  modes: readonly PlanMode[]
  mode: PlanMode
  onPick: (mode: PlanMode) => void
}) {
  const { id } = useChatSession()
  const { modeNotes } = useMessages().chatView
  const names = useModeNames()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button size="sm" variant="ghost" className="min-w-0 text-muted-foreground" />}
        data-testid="chat-plan-mode"
      >
        <span className="min-w-0 truncate">{names[mode]}</span>
        <Icon icon={ArrowDown01Icon} className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        className="w-auto max-w-80"
        // Where ⌘↵ approves the plan at once.
        finalFocus={() => chatField(id)}
      >
        <DropdownMenuRadioGroup value={mode} onValueChange={onPick}>
          {modes.map((each) => (
            <DropdownMenuRadioItem
              key={each}
              value={each}
              closeOnClick
              // The tick beside the name.
              className="items-start gap-2 py-1.5 *:data-[slot=dropdown-menu-radio-item-indicator]:top-2"
            >
              <Icon icon={MODE_ICONS[each]} className="mt-0.5 text-muted-foreground" />
              <span className="flex min-w-0 flex-col">
                {names[each]}
                <span className="text-xs text-pretty text-muted-foreground!">
                  {modeNotes[each]}
                </span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Where the user answers a plan, as they would in the agent's terminal: they
 * approve it, in the mode they pick where there are several, say no to it, or
 * write what to change in it, with which some let them approve it as well.
 */
export function PlanReply({
  ref,
  ask,
  onLeaveEditor,
}: {
  ref: Ref<AskAnswer> | undefined
  ask: PlanAsk
  /** Goes back from editing the plan, which Escape does first; `null` while the user does not. */
  onLeaveEditor: (() => void) | null
}) {
  const { chatView, common } = useMessages()
  const { id } = useChatSession()
  const place = planDraft(id)
  const draft = useChatViews(({ drafts }) => drafts[place] ?? '')
  /** The keys that approve it send what is in the message box, if something is. */
  const hasMessage = useChatViews(({ drafts }) => (drafts[id] ?? '').trim() !== '')
  const [picked, setPicked] = useState<PlanMode>()
  const mode = ask.modes.find((each) => each === picked) ?? ask.modes[0]
  const writes = draft.trim() !== ''
  /** Whether what is written can go along with a yes. */
  const goesAlong = writes && ask.card.takesWords === true
  const toField = () => chatField(id)?.focus({ preventScroll: true })
  const approve = () => ask.onAnswer(true, mode)
  const send = () => {
    sendChatMessage(id, place)
    toField()
  }
  /** Approves it, and says what is written right after. */
  const approveAndSend = () => {
    approve()
    sendChatMessage(id, place, true)
  }
  const confirm = goesAlong ? approveAndSend : writes ? send : approve

  useImperativeHandle(ref, () => ({
    answer(allow) {
      if (allow) confirm()
      else if (onLeaveEditor !== null) onLeaveEditor()
      // What is written is not to be lost.
      else if (!writes) ask.onAnswer(false)
    },
  }))

  const onKeyDown = (event: KeyboardEvent) => {
    if (composes(event)) return
    if (event.key === 'Escape' && writes) {
      event.stopPropagation()
      toField()
    }
    if (event.key !== 'Enter' || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (event.repeat) return
    if (isSubmitKey(event)) confirm()
    else if (writes) send()
  }

  return (
    <div className="border-t">
      <Textarea
        rows={1}
        className="block max-h-40 min-h-0 resize-none rounded-none border-0 px-4 pt-3 pb-0 font-content text-(length:--content-font-size)/[calc(1.25*var(--content-rem))] focus-visible:ring-0 dark:bg-transparent"
        placeholder={chatView.changePlan}
        aria-label={chatView.changePlan}
        value={draft}
        onChange={(event) => setChatDraft(place, event.target.value)}
        onKeyDown={onKeyDown}
        data-testid="chat-plan-reply"
      />
      <div
        className="flex items-end gap-2 py-3 pr-3 pl-1.25"
        onClickCapture={useStrayClicks()}
        data-find-ignore=""
      >
        {!writes && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => ask.onAnswer(false)}
            data-testid="chat-ask-cancel"
          >
            {ask.card.stops ? common.cancel : chatView.keepPlanning}
            {onLeaveEditor === null && <Kbd aria-hidden>Esc</Kbd>}
          </Button>
        )}
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
          {(!writes || goesAlong) && mode !== undefined && (
            <ModePicker modes={ask.modes} mode={mode} onPick={setPicked} />
          )}
          {goesAlong && (
            <Button
              size="sm"
              variant="outline"
              onClick={approveAndSend}
              data-testid="chat-plan-approve-and-send"
            >
              {chatView.approveAndSend}
              <SubmitKeys className="h-5" />
            </Button>
          )}
          <Button size="sm" onClick={writes ? send : approve} data-testid="chat-ask-confirm">
            {writes ? chatView.send : chatView.approvePlan}
            {writes ? (
              <Kbd aria-hidden className="bg-primary-foreground/15 text-primary-foreground/70">
                ↵
              </Kbd>
            ) : (
              !hasMessage && (
                <SubmitKeys className="h-5 *:bg-primary-foreground/15 *:text-primary-foreground/70" />
              )
            )}
          </Button>
        </span>
      </div>
    </div>
  )
}
