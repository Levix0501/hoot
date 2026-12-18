import 'notra-editor/styles.css'
import '../files/markdown-editor.css'
import '../issues/description-editor.css'
import { useEditor } from '@tiptap/react'
import {
  NotraEditorView,
  createDictionary,
  createNotraExtensions,
  markdownFeatures,
} from 'notra-editor'
import { browserLink } from '../../../shared/links'
import { api } from '../../lib/api'
import { openLink } from '../issues/markdown'

/** What the agent writes: what GitHub Flavored Markdown keeps, without pictures. */
const FEATURES = { ...markdownFeatures, underline: false, image: false }

/**
 * What the chat's agent says in plain words, shown as the Markdown it is, in
 * the editor Hoot's issues use, with nothing in it to type. Links open in
 * the default browser.
 */
export default function ChatProse({ markdown }: { markdown: string }) {
  const editor = useEditor(
    {
      extensions: createNotraExtensions({
        dictionary: createDictionary(),
        placeholder: '',
        features: FEATURES,
        markdown: { preserveSource: true },
        onLinkClick: (href) => {
          const target = browserLink(href)
          if (target !== null) api.openExternalLink(target)
          return true
        },
      }),
      content: markdown,
      contentType: 'markdown',
      editable: false,
      shouldRerenderOnTransaction: false,
      editorProps: {
        attributes: {
          class: 'notra-content',
          'data-testid': 'chat-agent-text',
          'data-user-text': '',
        },
        handleClick: (_view, _position, event) => openLink(event),
        handleDOMEvents: {
          // A middle click on a link opens nothing either.
          auxclick: (_view, event) => openLink(event),
        },
      },
    },
    [],
  )
  return (
    <NotraEditorView
      editor={editor}
      blockHandle={false}
      className="chat-prose issue-description min-w-0"
    />
  )
}
