import { useState } from 'react'
import type { Project } from '../../shared/ipc'
import { folderName } from '../../shared/paths'
import { useMessages } from '../lib/messages'
import { focusAfterOverlay, useAppStore } from '../store/app-store'
import { ProjectNameField } from './project-name-field'
import { Button } from './ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'

function EditProjectForm({ project }: { project: Project }) {
  const t = useMessages()
  const finish = useAppStore((state) => state.finishEditingProject)
  const [name, setName] = useState(project.name)
  const [icon, setIcon] = useState(project.icon)

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        finish({ name, icon })
      }}
    >
      <DialogHeader>
        <DialogTitle>{t.projects.edit}</DialogTitle>
      </DialogHeader>
      <ProjectNameField
        icon={icon}
        onIconChange={setIcon}
        value={name}
        onChange={(event) => setName(event.target.value)}
        // All of it, so that what is typed replaces it.
        onFocus={(event) => event.currentTarget.select()}
        // The name an empty one gives it.
        placeholder={folderName(project.root)}
      />
      <DialogFooter>
        <DialogClose render={<Button variant="outline" />} data-testid="edit-project-cancel">
          {t.common.cancel}
        </DialogClose>
        <Button type="submit" data-testid="edit-project-save">
          {t.common.save}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * Gives a project another name, blank for its folder's, and another icon:
 * Save or Enter; Cancel or Esc leaves it as it is.
 */
export function EditProjectDialog() {
  const project = useAppStore((state) =>
    state.projects.find(({ root }) => root === state.editingProject),
  )
  const finish = useAppStore((state) => state.finishEditingProject)
  // Kept while the dialog fades out after it closes.
  const [shown, setShown] = useState(project)
  if (project && project !== shown) setShown(project)

  return (
    <Dialog
      open={project !== undefined}
      onOpenChange={(open) => {
        if (!open) finish(null)
      }}
    >
      <DialogContent
        showCloseButton={false}
        finalFocus={focusAfterOverlay}
        data-testid="edit-project-dialog"
      >
        {shown && <EditProjectForm key={shown.id} project={shown} />}
      </DialogContent>
    </Dialog>
  )
}
