/**
 * Deleter: runs inside a utility process of its own, which deletes the
 * folder the main process sends it, and answers with why it could not
 * delete everything, or `null` (see `main/worktrees/deleter-process`). The
 * main process ends it then.
 */
import { deleteFolder } from '../main/worktrees/delete-folder'

process.parentPort.once('message', (event) => {
  void deleteFolder(event.data as string).then((problem) => process.parentPort.postMessage(problem))
})
