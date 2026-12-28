import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { GIVEN_MEDIA_FOLDER } from '../issues/issue-media'
import { temporaryFolderOf } from './temporary-folder'

/**
 * Saves a picture in `.hoot/tmp/media` of `folder`, a session's working
 * folder, where its agent is given it, and gives the file's path. The name
 * starts with where the picture is from: a page in the browser, or the
 * clipboard.
 */
export async function saveGivenPicture(
  folder: string,
  from: 'browser' | 'pasted',
  extension: string,
  bytes: Uint8Array,
): Promise<string> {
  const media = path.join(await temporaryFolderOf(folder), GIVEN_MEDIA_FOLDER)
  await fs.mkdir(media, { recursive: true })
  const name = `${from}-${Date.now()}-${randomBytes(3).toString('hex')}.${extension}`
  const file = path.join(media, name)
  await fs.writeFile(file, bytes)
  return file
}
