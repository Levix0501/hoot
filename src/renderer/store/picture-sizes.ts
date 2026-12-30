import { create } from 'zustand'
import type { Size } from '../lib/picture-view'

/**
 * The sizes of the pictures of chats, by their addresses, once the window had
 * them, so that a conversation shown again is as high as it was; `null` for
 * one that cannot be had.
 */
export const usePictureSizes = create<Readonly<Record<string, Size | null | undefined>>>(() => ({}))

/** Says what is known of a picture now that it loaded, or did not. */
export function learnPictureSize(src: string, size: Size | null): void {
  usePictureSizes.setState({ [src]: size })
}
