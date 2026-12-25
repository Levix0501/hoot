import { FolderIcon, FolderPlusIcon, GitBranchIcon, LinkIcon, XIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { CreateProjectResult } from '../../shared/ipc'
import type { ChosenFolder, CloneFolder } from '../../shared/new-projects'
import { api } from '../lib/api'
import { useMessages } from '../lib/messages'
import { errorMessage, focusAfterOverlay, useAppStore } from '../store/app-store'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from './ui/dialog'
import { InputGroup, InputGroupAddon, InputGroupInput } from './ui/input-group'
import { Label } from './ui/label'
import { Spinner } from './ui/spinner'

/** How long until Hoot looks for Git again while it is not installed, in milliseconds. */
const GIT_LOOK_INTERVAL_MS = 2_000

/** A row of the box that shows where the project's folder comes from. */
const ROW =
  'flex h-11 items-center gap-2 ps-3 pe-2 text-sm [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground'

/** Whether Git is installed; while it is not, it is looked for until it is. */
function useGitInstalled(): boolean {
  const [installed, setInstalled] = useState(true)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let current = true
    const look = async () => {
      const found = await api.isGitInstalled()
      if (!current) return
      setInstalled(found)
      if (!found) timer = setTimeout(() => void look(), GIT_LOOK_INTERVAL_MS)
    }
    void look()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [])
  return installed
}

/** A folder by its path, of which the last part always shows. */
function FolderPath({ parent, name }: { parent: string; name: string | null }) {
  return (
    <span className="flex min-w-0 flex-1" data-path="" data-testid="project-folder">
      <span className="truncate text-muted-foreground">{parent}</span>
      <span className="max-w-3/4 shrink-0 truncate">{name}</span>
    </span>
  )
}

/** What the project's folder comes from: one of this computer's, or a repository to clone. */
type Source =
  | { kind: 'folder'; folder: Extract<ChosenFolder, { kind: 'chosen' }> }
  | { kind: 'repository' }

/** The dialog's form; `onBusyChange` hears while the project is being created. */
function CreateProjectForm({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const t = useMessages()
  const close = useAppStore((state) => state.closeCreateProject)
  const gitInstalled = useGitInstalled()
  const [name, setName] = useState('')
  const [source, setSource] = useState<Source | null>(null)
  const [address, setAddress] = useState('')
  /** The folder picked to clone into a new one of, if any, and where that one will be. */
  const [parent, setParent] = useState<string | null>(null)
  const [clone, setClone] = useState<CloneFolder | null>(null)
  const [creating, setCreating] = useState(false)
  const [percent, setPercent] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const nameId = useId()
  const sourceId = useId()

  useEffect(() => api.onCloneProgress(setPercent), [])
  useEffect(() => {
    let current = true
    void api.cloneFolder(address, parent).then((folder) => {
      if (current) setClone(folder)
    })
    return () => {
      current = false
    }
  }, [address, parent])

  const cloning = creating && source?.kind === 'repository'
  const folderName =
    source === null ? null : source.kind === 'folder' ? source.folder.name : (clone?.name ?? null)
  const ready = folderName !== null && (source?.kind === 'folder' || gitInstalled)

  const chooseSource = (next: Source | null) => {
    setSource(next)
    setAddress('')
    setProblem(null)
    // What was pressed is gone; the address takes the focus by itself.
    if (next?.kind !== 'repository') nameRef.current?.focus()
  }

  const chooseFolder = async () => {
    const chosen = await api
      .chooseProjectFolder()
      .catch((error: unknown) => ({ kind: 'error' as const, message: errorMessage(error) }))
    if (chosen.kind === 'chosen') chooseSource({ kind: 'folder', folder: chosen })
    else setProblem(chosen.kind === 'error' ? chosen.message : null)
  }

  const chooseParent = async () => {
    const picked = await api.chooseCloneParent()
    if (picked !== null) setParent(picked)
  }

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (!ready || creating || source === null) return
    setCreating(true)
    onBusyChange(true)
    setPercent(0)
    setProblem(null)
    const result = await api
      .createProject({
        name,
        source:
          source.kind === 'folder'
            ? { kind: 'folder', path: source.folder.path }
            : { kind: 'repository', address, parent },
      })
      .catch((error: unknown): CreateProjectResult => ({
        kind: 'error',
        message: errorMessage(error),
      }))
    setCreating(false)
    onBusyChange(false)
    if (result.kind === 'error') setProblem(result.message)
    else close(result.kind === 'cancelled' ? undefined : result)
  }

  /** Takes back the source, for another one. */
  const clearButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={t.common.remove}
      disabled={creating}
      onClick={() => chooseSource(null)}
      data-testid="project-source-clear"
    >
      <XIcon />
    </Button>
  )

  return (
    <form onSubmit={(event) => void create(event)}>
      <div className="flex items-center px-4 pt-3">
        <DialogTitle className="flex-1">{t.projects.add}</DialogTitle>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t.common.close}
          // It cancels a clone, which may take long.
          disabled={creating && !cloning}
          onClick={() => (cloning ? api.cancelCreateProject() : close())}
          data-testid="create-project-close"
        >
          <XIcon />
        </Button>
      </div>

      <div className="grid gap-4 p-4">
        <div className="grid gap-2">
          <Label htmlFor={nameId}>{t.projects.new.name}</Label>
          <InputGroup>
            <InputGroupAddon>
              <FolderIcon />
            </InputGroupAddon>
            <InputGroupInput
              ref={nameRef}
              id={nameId}
              value={name}
              onChange={(event) => setName(event.target.value)}
              readOnly={creating}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              maxLength={200}
              // The name an empty one gives it.
              placeholder={folderName ?? undefined}
              data-testid="project-name-input"
            />
          </InputGroup>
        </div>

        <div className="grid gap-2" role="group" aria-labelledby={sourceId}>
          <Label id={sourceId}>{t.projects.new.source}</Label>
          <div className="divide-y rounded-lg border" data-testid="project-source">
            {source === null && (
              <div className="flex flex-wrap justify-center gap-2 p-6">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => void chooseFolder()}
                  data-testid="project-source-folder"
                >
                  <FolderPlusIcon />
                  {t.projects.new.localFolder}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => chooseSource({ kind: 'repository' })}
                  data-testid="project-source-repository"
                >
                  <GitBranchIcon />
                  {t.projects.new.remoteRepository}
                </Button>
              </div>
            )}
            {source?.kind === 'folder' && (
              <div className={ROW}>
                <FolderIcon />
                <FolderPath parent={source.folder.shownParent} name={source.folder.name} />
                {clearButton}
              </div>
            )}
            {source?.kind === 'repository' && (
              <>
                <div className={ROW}>
                  <LinkIcon />
                  <input
                    value={address}
                    onChange={(event) => {
                      setAddress(event.target.value)
                      setProblem(null)
                    }}
                    readOnly={creating}
                    autoFocus
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="https://github.com/owner/repo"
                    aria-label={t.projects.new.repositoryAddress}
                    className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
                    data-testid="project-address-input"
                  />
                  {clearButton}
                </div>
                <div className={ROW}>
                  <FolderIcon />
                  <FolderPath parent={clone?.shownParent ?? ''} name={clone?.name ?? null} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={creating}
                    onClick={() => void chooseParent()}
                    data-testid="project-parent-change"
                  >
                    {t.projects.new.changeFolder}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>

        {problem !== null && (
          <p
            className="max-h-40 overflow-auto rounded-md bg-destructive/10 px-3 py-2 text-xs whitespace-pre-wrap text-destructive [overflow-wrap:anywhere]"
            role="alert"
            data-path=""
            data-testid="create-project-problem"
          >
            {problem}
          </p>
        )}
      </div>

      <DialogFooter className="m-0 flex-row items-center justify-end gap-3 px-4 py-3 sm:flex-row">
        {!gitInstalled && (
          <span
            className="flex flex-1 items-center gap-2 text-xs text-muted-foreground"
            data-testid="git-missing"
          >
            {t.projects.new.gitMissing}
            <Button type="button" variant="outline" size="xs" onClick={() => api.installGit()}>
              {t.projects.new.installGit}
            </Button>
          </span>
        )}
        <Button
          type="submit"
          size="sm"
          className="tabular-nums"
          disabled={!ready || creating}
          data-testid="create-project"
        >
          {creating && <Spinner />}
          {cloning
            ? t.projects.new.cloning(percent)
            : creating
              ? t.projects.new.creating
              : t.projects.add}
        </Button>
      </DialogFooter>
    </form>
  )
}

/**
 * The dialog that creates a project: its name, blank for its folder's, and
 * where that folder comes from, one of this computer's or a repository to
 * clone. It stays open while the project is being created, and says why when
 * it could not be.
 */
export function CreateProjectDialog() {
  const open = useAppStore((state) => state.creatingProject)
  const close = useAppStore((state) => state.closeCreateProject)
  const busy = useRef(false)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy.current) close()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="gap-0 p-0 sm:max-w-lg"
        finalFocus={focusAfterOverlay}
        data-testid="create-project-dialog"
      >
        <CreateProjectForm
          onBusyChange={(value) => {
            busy.current = value
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
