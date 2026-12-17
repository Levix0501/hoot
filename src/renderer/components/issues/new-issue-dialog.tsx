import { FolderIcon, SendIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import { issueTitle } from '../../../shared/issues'
import { projectLabel } from '../../lib/issue-projects'
import { priorityLabel, statusLabel } from '../../lib/issue-properties'
import { MODIFIER_KEYS } from '../../lib/shortcuts'
import { useAppStore } from '../../store/app-store'
import { ComposerDialog, type ComposerDialogHandle } from '../composer-dialog'
import { dropdownMenuParts } from '../menu-parts'
import { ProjectAgentMenuEntries } from '../new-session-menu-entries'
import { Button } from '../ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../ui/dropdown-menu'
import { Kbd } from '../ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '../ui/tooltip'
import { PriorityIcon, StatusIcon } from './issue-icons'
import { PriorityPicker, ProjectPicker, StatusPicker } from './property-picker'
import { useIssueProjects } from './use-issue-projects'

/** The small rounded buttons of the status and the priority, in the footer. */
const PROPERTY_CHIP = 'rounded-full px-2.5'

/**
 * Linear's new issue dialog: the project the issue goes to over a page with
 * its title and its description, which has block handles, and its status and
 * priority beside the buttons that create it. There is one draft, wherever
 * the dialog opens: what is entered stays when the dialog closes, until the
 * issue is created. ⌘ Enter (Ctrl+Enter on Windows and Linux) creates the
 * issue and ⌘⌥ Enter (Ctrl+Alt+Enter) creates it and shows it. Create & Send,
 * for an issue of a project, opens the usable agents menu, as an issue's send
 * button does: choosing one creates the issue and sends it to that agent.
 */
export function NewIssueDialog() {
  const open = useAppStore((state) => state.newIssueDialogOpen)
  const draft = useAppStore((state) => state.newIssueDraft)
  const projects = useIssueProjects()
  const project = projects.find(({ id }) => id === draft.projectId)
  const updateNewIssueDraft = useAppStore((state) => state.updateNewIssueDraft)
  const createIssue = useAppStore((state) => state.createIssue)
  const sendIssueToAgent = useAppStore((state) => state.sendIssueToAgent)
  const closeNewIssue = useAppStore((state) => state.closeNewIssue)
  const [creating, setCreating] = useState(false)
  // A new editor for each issue, since an editor only shows what it starts with.
  const [editorKey, setEditorKey] = useState(0)
  const composer = useRef<ComposerDialogHandle>(null)
  const canCreate = issueTitle(draft.title) !== '' && !creating
  // An issue is sent to an agent in a worktree of its project.
  const canSend = canCreate && project !== undefined

  /** Creates the issue; with `andShow`, shows it; with `sendTo`, sends it to that agent. */
  const create = async ({
    andShow = false,
    sendTo,
  }: { andShow?: boolean; sendTo?: string } = {}) => {
    if (!canCreate) return
    // What was typed into the description a moment ago.
    composer.current?.flush()
    setCreating(true)
    try {
      const created = await createIssue({ open: andShow })
      if (created === null) return
      // Also when the dialog opens again while it is still fading out.
      setEditorKey((key) => key + 1)
      // Creating its worktree takes a while, which its send buttons show; the dialog is closed by then.
      if (sendTo !== undefined) void sendIssueToAgent(created.id, sendTo)
    } finally {
      setCreating(false)
    }
  }

  return (
    <ComposerDialog
      ref={composer}
      open={open}
      onOpenChange={(next) => {
        if (!next) closeNewIssue()
      }}
      headerPrefix={
        <ProjectPicker
          projects={projects}
          value={project ? project.id : null}
          onChange={(projectId) => updateNewIssueDraft({ projectId })}
          triggerProps={{
            render: (
              <Button
                variant="secondary"
                size="xs"
                className="max-w-56 gap-1.5 rounded-md px-1.5 font-normal"
                aria-label={`Project: ${project ? projectLabel(project) : 'No project'}`}
                data-testid="new-issue-project"
                data-project-id={project?.id}
              />
            ),
          }}
        >
          <FolderIcon className="size-3.5 text-muted-foreground" />
          <span className="min-w-0 truncate" data-path={project ? '' : undefined}>
            {project ? projectLabel(project) : 'No project'}
          </span>
        </ProjectPicker>
      }
      heading="New issue"
      title={draft.title}
      onTitleChange={(title) => updateNewIssueDraft({ title })}
      titlePlaceholder="Issue title"
      body={draft.description}
      onBodyChange={(description) => updateNewIssueDraft({ description })}
      // On this computer, whichever project the issue is for: they go with it to the
      // computer of its project as it is created (see `createIssue`).
      bodyMediaPlaceId={null}
      editorKey={editorKey}
      footerStart={
        <>
          <StatusPicker
            value={draft.status}
            onChange={(status) => updateNewIssueDraft({ status })}
            triggerProps={{
              render: (
                <Button
                  variant="outline"
                  size="xs"
                  className={PROPERTY_CHIP}
                  aria-label={`Status: ${statusLabel(draft.status)}`}
                  data-testid="new-issue-status"
                  data-status={draft.status}
                />
              ),
            }}
          >
            <StatusIcon status={draft.status} className="size-3.5" />
            {statusLabel(draft.status)}
          </StatusPicker>
          <PriorityPicker
            value={draft.priority}
            onChange={(priority) => updateNewIssueDraft({ priority })}
            triggerProps={{
              render: (
                <Button
                  variant="outline"
                  size="xs"
                  className={PROPERTY_CHIP}
                  aria-label={`Priority: ${priorityLabel(draft.priority)}`}
                  data-testid="new-issue-priority"
                  data-priority={draft.priority}
                />
              ),
            }}
          >
            <PriorityIcon priority={draft.priority} className="size-3.5" />
            {draft.priority === 0 ? 'Priority' : priorityLabel(draft.priority)}
          </PriorityPicker>
        </>
      }
      footerEnd={
        <>
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={!canSend}
              render={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!canSend}
                  data-testid="new-issue-create-and-send"
                />
              }
            >
              <SendIcon />
              Create & Send
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="top"
              align="end"
              className="w-auto min-w-48 [app-region:no-drag]"
            >
              {project && (
                <ProjectAgentMenuEntries
                  components={dropdownMenuParts}
                  projectRoot={project.root}
                  onSelect={(agentId) => void create({ sendTo: agentId })}
                  testId="new-issue-send-agent"
                  failure="Could not start a session."
                />
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger render={<span className="flex" />}>
              {/* While it cannot create, it is still what the pointer is on, like any other button. */}
              <Button
                size="sm"
                className="disabled:pointer-events-auto"
                disabled={!canCreate}
                aria-keyshortcuts={MODIFIER_KEYS.submitAriaShortcut}
                onClick={() => void create()}
                data-testid="new-issue-create"
              >
                Create issue
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="grid justify-items-start gap-1">
              <span className="flex items-center gap-1">
                <Kbd>{MODIFIER_KEYS.mod}</Kbd>
                <Kbd>Enter</Kbd>
                to create the issue
              </span>
              <span className="flex items-center gap-1">
                <Kbd>{MODIFIER_KEYS.mod}</Kbd>
                <Kbd>{MODIFIER_KEYS.alt}</Kbd>
                <Kbd>Enter</Kbd>
                to create it and open it
              </span>
            </TooltipContent>
          </Tooltip>
        </>
      }
      onSubmit={(andShow) => void create({ andShow })}
      testId="new-issue-dialog"
      headingTestId="new-issue-heading"
      closeTestId="new-issue-close"
      titleTestId="new-issue-title"
      bodyTestId="new-issue-description"
    />
  )
}
