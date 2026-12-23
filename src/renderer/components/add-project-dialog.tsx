import { rich, useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './ui/alert-dialog'

/** The name of a file or a command, in a sentence. */
function Code({ children }: { children: string }) {
  return <code className="font-mono text-foreground">{children}</code>
}

/**
 * Asks before Hoot runs `git init` in a folder, or makes the first commit of
 * a repository without one: it says how many files the commit would hold, and
 * while the folder has no `.gitignore`, that files such as `.env` and
 * `node_modules` would be committed too.
 */
export function AddProjectDialog() {
  const t = useMessages()
  const confirmation = useAppStore((state) => state.addProjectConfirmation)
  const answer = useAppStore((state) => state.answerAddProject)
  const folder = (
    <span className="font-mono text-foreground [overflow-wrap:anywhere]" data-path="">
      {confirmation?.folder}
    </span>
  )

  return (
    <AlertDialog
      open={confirmation !== null}
      onOpenChange={(open) => {
        if (!open) void answer(false)
      }}
    >
      <AlertDialogContent
        finalFocus={focusAfterOverlay}
        data-testid="add-project-dialog"
        data-folder={confirmation?.folder}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            {confirmation?.mode === 'init' ? t.projects.initTitle : t.projects.commitTitle}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {rich(
              confirmation?.mode === 'init'
                ? t.projects.initBody(folder, confirmation.fileCount, <Code>git init</Code>)
                : t.projects.commitBody(folder, confirmation?.fileCount ?? 0),
            )}
            {confirmation !== null && !confirmation.hasGitignore && (
              <>
                {t.common.sentenceGap}
                {rich(
                  t.projects.noGitignore(
                    <Code>.gitignore</Code>,
                    <Code>.env</Code>,
                    <Code>node_modules</Code>,
                  ),
                )}
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => void answer(false)} data-testid="add-project-cancel">
            {t.common.cancel}
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => void answer(true)} data-testid="add-project-confirm">
            {confirmation?.mode === 'init' ? t.projects.initAndAdd : t.projects.commitAndAdd}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
