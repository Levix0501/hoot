import type { Editor } from '@tiptap/core'
import { getNotraStorage, type NotraDictionary } from 'notra-editor'
import { useEffect, useSyncExternalStore } from 'react'
import { messages, onLanguageChanged } from '../../shared/i18n/messages'

/** What notra-editor's own menus, labels and placeholders say, in the language the page shows in. */
export function editorDictionary(): NotraDictionary {
  return messages().editor
}

/**
 * Keeps an open editor in the language the page shows in, which one made in
 * another, such as a preview kept while its tab does not show, takes on: its
 * dictionary, and `placeholder`, if it has one of its own.
 */
export function useEditorLanguage(editor: Editor | null, placeholder?: string): void {
  const dictionary = useSyncExternalStore(onLanguageChanged, editorDictionary)
  useEffect(() => {
    if (editor === null || editor.isDestroyed) return
    const storage = getNotraStorage(editor)
    if (storage.dictionary === dictionary && storage.placeholder === placeholder) return
    Object.assign(storage, { dictionary, placeholder })
    // Its labels and menus read them again on such a transaction, as after `useNotraEditor` changes them.
    editor.view.dispatch(
      editor.state.tr.setMeta('notraStorageUpdated', true).setMeta('addToHistory', false),
    )
  }, [editor, placeholder, dictionary])
}
