import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from 'electron'
import { messages } from '../../shared/i18n/messages'

/**
 * The menu of a browser tab's page, pressed at `target`: what there is to do
 * with the text there, or else where the page goes; and the developer tools,
 * which show what was pressed.
 */
export function pageMenu(
  page: WebContents,
  target: ContextMenuParams,
): MenuItemConstructorOptions[] {
  const { menu, window, browser } = messages()
  const { isEditable, editFlags, selectionText, x, y } = target
  const history = page.navigationHistory
  const copy = { label: menu.copy, enabled: editFlags.canCopy, click: () => page.copy() }
  const items: MenuItemConstructorOptions[] = isEditable
    ? [
        { label: menu.cut, enabled: editFlags.canCut, click: () => page.cut() },
        copy,
        { label: menu.paste, enabled: editFlags.canPaste, click: () => page.paste() },
      ]
    : selectionText.trim() !== ''
      ? [copy]
      : [
          { label: window.back, enabled: history.canGoBack(), click: () => history.goBack() },
          {
            label: window.forward,
            enabled: history.canGoForward(),
            click: () => history.goForward(),
          },
          { label: browser.reload, click: () => page.reload() },
        ]
  return [
    ...items,
    { type: 'separator' },
    { label: browser.inspect, click: () => page.inspectElement(x, y) },
  ]
}
