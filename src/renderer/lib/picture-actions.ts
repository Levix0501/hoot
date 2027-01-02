import { messages } from '../../shared/i18n/messages'
import { issueMediaExtension } from '../../shared/issue-media'
import { api } from './api'
import type { ChatPicture } from './chat-pictures'
import { toast } from './toast'

/** A picture as it is, by the window's address of it; rejects where it cannot be had. */
export async function readPicture({ src }: ChatPicture): Promise<Blob> {
  const response = await fetch(src)
  if (!response.ok) throw new Error(`${src} cannot be had: ${response.status}`)
  return response.blob()
}

export async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer())
}

/** A picture of any type the window shows as a PNG, the one that every program takes from the clipboard. */
async function asPng(picture: Blob): Promise<Blob> {
  if (picture.type === 'image/png') return picture
  const image = new Image()
  image.src = URL.createObjectURL(picture)
  try {
    await image.decode()
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight)
    canvas.getContext('2d')!.drawImage(image, 0, 0)
    return await canvas.convertToBlob({ type: 'image/png' })
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

/** Puts a picture on the clipboard, and tells whether it is there; a toast says so where it is not. */
export async function copyPicture(picture: ChatPicture): Promise<boolean> {
  try {
    await api.writeClipboardPicture(await bytesOf(await asPng(await readPicture(picture))))
    return true
  } catch (error) {
    console.error('Could not copy a picture:', error)
    toast.error(messages().chatView.picture.couldNotCopy)
    return false
  }
}

/** What a picture is to be saved as: the name of its file, if it is one's, with the extension of what it is now. */
export function nameToSave({ path, name }: ChatPicture, type: string, unnamed: string): string {
  const stem = (path === null && name === '' ? unnamed : name).replace(/\.[^.]*$/, '')
  const extension = issueMediaExtension(type)
  return extension === null ? stem : `${stem}.${extension}`
}

/** Has the user save a picture where they like. */
export async function savePicture(picture: ChatPicture): Promise<void> {
  const { unnamed, couldNotSave } = messages().chatView.picture
  try {
    const blob = await readPicture(picture)
    await api.saveFile(nameToSave(picture, blob.type, unnamed), await bytesOf(blob))
  } catch (error) {
    console.error('Could not save a picture:', error)
    toast.error(couldNotSave)
  }
}
