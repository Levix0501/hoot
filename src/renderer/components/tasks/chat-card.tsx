import { ChevronDownIcon, XIcon } from 'lucide-react'
import { useRef } from 'react'
import { priorityLabel } from '../../lib/issue-properties'
import { cn } from '../../lib/utils'
import { useAppStore } from '../../store/app-store'
import { useIssueChat, type ChatCard, type ChatCardField } from '../../store/issue-chat-store'
import { ChatAgentMenuEntries } from '../chat-agent-menu'
import { DescriptionEditor } from '../issues/description-editor'
import { PriorityIcon } from '../issues/issue-icons'
import { PriorityPicker } from '../issues/property-picker'
import { TitleField } from '../issues/title-field'
import { dropdownMenuParts } from '../menu-parts'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { chatField, focusChat, ProjectChip, queuedAgent, Shot } from './chat-parts'
import { flyToRow } from './fly'

/** The small round buttons of an issue's properties, as in the New issue dialog. */
const CHIP = 'rounded-full px-2.5'

/**
 * An issue the chat's agent wrote, as a card: everything on it is typed or
 * picked where it shows. While it is a draft, what is said in the chat
 * changes it, and what the agent changed is pointed out; Confirm ends that,
 * and the agents to queue it for show at once. Picking one adds the issue
 * to the queue, where the card glides to (see `flyToRow`); a card whose
 * project is not one of this computer's waits for one to be picked first.
 */
export function IssueCard({ card }: { card: ChatCard }) {
  // The agents show as soon as the issue is confirmed.
  const picking = useIssueChat((state) => state.picking === card.id)
  const picked = useRef(false)
  // While the agent rewrites it, it is not written on.
  const rewriting = useIssueChat((state) => state.work !== null && state.active === card.id)
  const flash = (field: ChatCardField): string | false =>
    card.changed.includes(field) && 'chat-flash'
  // Its issue is made in its project, which has to be one of this computer's.
  const inProject = useAppStore((state) =>
    state.projects.some((project) => project.id === card.projectId),
  )
  const article = useRef<HTMLElement>(null)
  return (
    <article
      ref={article}
      className={cn(
        'group/card relative rounded-2xl border bg-card px-5 pt-4 pb-3.5 text-card-foreground transition-opacity duration-200',
        rewriting && 'opacity-60',
      )}
      inert={rewriting}
      aria-label="Issue"
      data-testid="chat-card"
      data-card={card.id}
      data-stage={card.stage}
    >
      <div className="flex items-start gap-2">
        <TitleField
          // Typed here, or rewritten by the agent, which starts the field over.
          key={card.rev}
          value={card.title}
          onChange={(title) => useIssueChat.getState().edit(card.id, { title })}
          placeholder="Issue title"
          aria-label="Title"
          className={cn('rounded-md text-[17px]/6 font-semibold md:text-[17px]/6', flash('title'))}
          data-user-text=""
          data-testid="chat-card-title"
        />
        <Button
          variant="ghost"
          size="icon-xs"
          className="-mt-0.5 -mr-2 text-muted-foreground opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100"
          onClick={() => {
            useIssueChat.getState().discard(card.id)
            focusChat()
          }}
          aria-label="Discard"
          data-testid="chat-card-discard"
        >
          <XIcon />
        </Button>
      </div>
      <DescriptionEditor
        // Rewritten by the agent, it starts over with what the agent wrote.
        key={card.rev}
        markdown={card.body}
        onChange={(body) => useIssueChat.getState().edit(card.id, { body })}
        // Pictures and videos in it, as an issue written by hand has, are on this computer.
        mediaPlaceId={null}
        className={cn('mt-2 rounded-md', flash('body'))}
        testId="chat-card-body"
      />
      {card.media.length > 0 && (
        <div
          className={cn('mt-3 flex w-fit flex-wrap gap-2 rounded-lg', flash('media'))}
          data-testid="chat-card-media"
        >
          {card.media.map((media) => (
            <Shot key={media.id} media={media} className="size-14 rounded-lg" />
          ))}
        </div>
      )}
      <footer className="mt-4 flex flex-wrap items-center gap-1.5">
        <PriorityPicker
          value={card.priority}
          onChange={(priority) => useIssueChat.getState().edit(card.id, { priority })}
          triggerProps={{
            render: (
              <Button
                variant="outline"
                size="xs"
                className={cn(CHIP, flash('priority'))}
                aria-label={`Priority: ${priorityLabel(card.priority)}`}
                data-testid="chat-card-priority"
                data-priority={card.priority}
              />
            ),
          }}
        >
          <PriorityIcon priority={card.priority} className="size-3.5" />
          {card.priority === 0 ? 'Priority' : priorityLabel(card.priority)}
        </PriorityPicker>
        <ProjectChip
          projectId={card.projectId}
          // The draft being talked about takes the chat with it to its project.
          onChange={(projectId) => {
            const chat = useIssueChat.getState()
            if (card.stage === 'draft') chat.setProject(projectId)
            else chat.edit(card.id, { projectId })
          }}
          testId="chat-card-project"
        />
        {card.stage === 'draft' && (
          <Button
            size="sm"
            // At the end of the row, also on a row of its own in a narrow card.
            className="ml-auto"
            disabled={card.title.trim() === ''}
            onClick={() => useIssueChat.getState().confirm(card.id)}
            data-testid="chat-card-confirm"
          >
            Confirm
          </Button>
        )}
        {card.stage === 'confirmed' && (
          <DropdownMenu
            open={picking}
            onOpenChange={(shown) => useIssueChat.getState().setPicking(shown ? card.id : null)}
          >
            <DropdownMenuTrigger
              render={
                <Button
                  size="sm"
                  className="ml-auto"
                  disabled={card.title.trim() === '' || !inProject}
                  data-testid="chat-card-queue"
                />
              }
            >
              Add to queue
              <ChevronDownIcon data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-auto min-w-52"
              // Once it is queued the next thing is said; otherwise back to the button.
              finalFocus={() => (picked.current ? (chatField() ?? false) : true)}
            >
              <ChatAgentMenuEntries
                components={dropdownMenuParts}
                testId="chat-card-queue-agent"
                failure="Could not queue the issue."
                onSelect={(agentId) => {
                  const agent = queuedAgent(agentId)
                  if (agent === null) return
                  picked.current = true
                  void useIssueChat
                    .getState()
                    .enqueue(card.id, agent, (issueId, commit) =>
                      flyToRow(article.current, issueId, commit),
                    )
                }}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </footer>
    </article>
  )
}
