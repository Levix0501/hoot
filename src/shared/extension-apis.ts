/**
 * What the `chrome` object of an extension lacks in Electron, which Hoot adds
 * for the extensions its browser tabs run: a preload script puts it in their
 * pages and service workers (see `installApis`), and the main process answers
 * it (see `ExtensionBridge`). Without imports, as the preload script runs in
 * a sandbox, which loads nothing else.
 */

/** A part of `chrome`: what it adds takes the place of what Electron has there. */
export interface ExtensionNamespace {
  /** Where it is under `chrome`, such as `storage.sync`. */
  path: string
  /** The permissions that give it: an extension needs one of them. Every extension has it without. */
  permissions?: readonly string[]
  /** What the main process answers. */
  methods?: readonly string[]
  /**
   * What is answered in the page, always the same, for what Hoot's browser
   * tabs have nothing behind: there are no bookmarks, for one.
   */
  answers?: Readonly<Record<string, unknown>>
  /** What cannot be done here: these fail, by their names, with the reason. */
  refuses?: Readonly<Record<string, string>>
  events?: readonly string[]
  constants?: Readonly<Record<string, unknown>>
}

/** A browser setting under `chrome.privacy`: here an extension reads Chrome's default, and cannot change it. */
function setting(path: string, value: unknown): ExtensionNamespace {
  return {
    path: `privacy.${path}`,
    permissions: ['privacy'],
    answers: {
      get: { value, levelOfControl: 'not_controllable' },
      set: undefined,
      clear: undefined,
    },
    events: ['onChange'],
  }
}

const NO_BOOKMARKS = 'There are no bookmarks here.'

export const EXTENSION_NAMESPACES: readonly ExtensionNamespace[] = [
  // Hoot's own, for the extensions that come with it alone (see `ExtensionAgents`).
  {
    path: 'hoot',
    permissions: ['hoot'],
    methods: ['getAgents', 'ask', 'stopAsking', 'getLanguage'],
    events: ['onAnswering', 'onLanguageChanged'],
  },
  { path: 'runtime', methods: ['openOptionsPage'], events: ['onInstalled', 'onStartup'] },
  {
    path: 'tabs',
    methods: [
      'query',
      'get',
      'getCurrent',
      'create',
      'update',
      'remove',
      'reload',
      'goBack',
      'goForward',
    ],
    events: [
      'onCreated',
      'onUpdated',
      'onActivated',
      'onRemoved',
      'onHighlighted',
      'onReplaced',
      'onMoved',
      'onAttached',
      'onDetached',
      'onZoomChange',
    ],
    constants: { TAB_ID_NONE: -1, TAB_INDEX_NONE: -1 },
  },
  {
    path: 'windows',
    methods: ['get', 'getCurrent', 'getLastFocused', 'getAll', 'create', 'update', 'remove'],
    events: ['onCreated', 'onRemoved', 'onFocusChanged', 'onBoundsChanged'],
    constants: { WINDOW_ID_NONE: -1, WINDOW_ID_CURRENT: -2 },
  },
  {
    path: 'action',
    methods: [
      'setTitle',
      'getTitle',
      'setIcon',
      'setPopup',
      'getPopup',
      'setBadgeText',
      'getBadgeText',
      'setBadgeBackgroundColor',
      'getBadgeBackgroundColor',
      'setBadgeTextColor',
      'getBadgeTextColor',
      'enable',
      'disable',
      'isEnabled',
    ],
    answers: { getUserSettings: { isOnToolbar: true } },
    refuses: { openPopup: 'A popup opens only once its button is pressed.' },
    events: ['onClicked', 'onUserSettingsChanged'],
  },
  {
    path: 'contextMenus',
    permissions: ['contextMenus'],
    methods: ['create', 'update', 'remove', 'removeAll'],
    events: ['onClicked'],
    constants: {
      ACTION_MENU_TOP_LEVEL_LIMIT: 6,
      ContextType: {
        ALL: 'all',
        PAGE: 'page',
        FRAME: 'frame',
        SELECTION: 'selection',
        LINK: 'link',
        EDITABLE: 'editable',
        IMAGE: 'image',
        VIDEO: 'video',
        AUDIO: 'audio',
        LAUNCHER: 'launcher',
        BROWSER_ACTION: 'browser_action',
        PAGE_ACTION: 'page_action',
        ACTION: 'action',
      },
      ItemType: {
        NORMAL: 'normal',
        CHECKBOX: 'checkbox',
        RADIO: 'radio',
        SEPARATOR: 'separator',
      },
    },
  },
  {
    path: 'webNavigation',
    permissions: ['webNavigation'],
    methods: ['getFrame', 'getAllFrames'],
    events: [
      'onBeforeNavigate',
      'onCommitted',
      'onDOMContentLoaded',
      'onCompleted',
      'onErrorOccurred',
      'onCreatedNavigationTarget',
      'onReferenceFragmentUpdated',
      'onHistoryStateUpdated',
      'onTabReplaced',
    ],
  },
  {
    path: 'cookies',
    permissions: ['cookies'],
    methods: ['get', 'getAll', 'set', 'remove', 'getAllCookieStores'],
    events: ['onChanged'],
    constants: {
      SameSiteStatus: {
        NO_RESTRICTION: 'no_restriction',
        LAX: 'lax',
        STRICT: 'strict',
        UNSPECIFIED: 'unspecified',
      },
    },
  },
  {
    path: 'notifications',
    permissions: ['notifications'],
    methods: ['create', 'update', 'clear', 'getAll'],
    answers: { getPermissionLevel: 'granted' },
    events: [
      'onClosed',
      'onClicked',
      'onButtonClicked',
      'onPermissionLevelChanged',
      'onShowSettings',
    ],
    constants: {
      TemplateType: { BASIC: 'basic', IMAGE: 'image', LIST: 'list', PROGRESS: 'progress' },
      PermissionLevel: { GRANTED: 'granted', DENIED: 'denied' },
    },
  },
  {
    path: 'permissions',
    methods: ['contains', 'getAll', 'request'],
    answers: { remove: false },
    events: ['onAdded', 'onRemoved'],
  },
  { path: 'storage', permissions: ['storage'], events: ['onChanged'] },
  {
    path: 'storage.sync',
    permissions: ['storage'],
    methods: ['get', 'set', 'remove', 'clear', 'getBytesInUse', 'getKeys'],
    answers: { setAccessLevel: undefined },
    events: ['onChanged'],
    constants: {
      QUOTA_BYTES: 102_400,
      QUOTA_BYTES_PER_ITEM: 8_192,
      MAX_ITEMS: 512,
      MAX_WRITE_OPERATIONS_PER_HOUR: 1_800,
      MAX_WRITE_OPERATIONS_PER_MINUTE: 120,
    },
  },
  { path: 'commands', methods: ['getAll'], events: ['onCommand', 'onChanged'] },
  {
    path: 'extension',
    answers: { isAllowedFileSchemeAccess: false, isAllowedIncognitoAccess: false },
  },
  {
    path: 'sidePanel',
    permissions: ['sidePanel'],
    answers: {
      setOptions: undefined,
      getOptions: { enabled: false },
      setPanelBehavior: undefined,
      getPanelBehavior: { openPanelOnActionClick: false },
      close: undefined,
    },
    refuses: { open: 'There is no side panel here.' },
    events: ['onOpened', 'onClosed'],
  },
  {
    path: 'fontSettings',
    permissions: ['fontSettings'],
    answers: {
      getFontList: [],
      getFont: { fontId: '', levelOfControl: 'not_controllable' },
      setFont: undefined,
      clearFont: undefined,
    },
  },
  {
    path: 'history',
    permissions: ['history'],
    answers: {
      search: [],
      getVisits: [],
      addUrl: undefined,
      deleteUrl: undefined,
      deleteRange: undefined,
      deleteAll: undefined,
    },
    events: ['onVisited', 'onVisitRemoved'],
  },
  {
    path: 'bookmarks',
    permissions: ['bookmarks'],
    answers: {
      get: [],
      getChildren: [],
      getRecent: [],
      getTree: [{ id: '0', title: '', children: [] }],
      getSubTree: [],
      search: [],
    },
    refuses: {
      create: NO_BOOKMARKS,
      move: NO_BOOKMARKS,
      update: NO_BOOKMARKS,
      remove: NO_BOOKMARKS,
      removeTree: NO_BOOKMARKS,
    },
    events: ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered'],
  },
  {
    path: 'sessions',
    permissions: ['sessions'],
    answers: { getRecentlyClosed: [], getDevices: [] },
    refuses: { restore: 'Closed tabs are not kept here.' },
    events: ['onChanged'],
    constants: { MAX_SESSION_RESULTS: 25 },
  },
  {
    path: 'downloads',
    permissions: ['downloads'],
    answers: { search: [], erase: [], setUiOptions: undefined },
    refuses: { download: 'Extensions cannot download files here.' },
    events: ['onCreated', 'onErased', 'onChanged', 'onDeterminingFilename'],
  },
  {
    path: 'identity',
    permissions: ['identity'],
    answers: { getProfileUserInfo: { email: '', id: '' }, getAccounts: [] },
    refuses: {
      getAuthToken: 'There is no browser account here.',
      launchWebAuthFlow: 'There is no window to sign in with here.',
    },
    events: ['onSignInChanged'],
  },
  setting('network.networkPredictionEnabled', true),
  setting('network.webRTCIPHandlingPolicy', 'default'),
  setting('services.alternateErrorPagesEnabled', false),
  setting('services.autofillAddressEnabled', true),
  setting('services.autofillCreditCardEnabled', true),
  setting('services.autofillEnabled', true),
  setting('services.passwordSavingEnabled', true),
  setting('services.safeBrowsingEnabled', true),
  setting('services.searchSuggestEnabled', true),
  setting('services.spellingServiceEnabled', false),
  setting('services.translationServiceEnabled', false),
  setting('websites.hyperlinkAuditingEnabled', true),
  setting('websites.referrersEnabled', true),
  setting('websites.thirdPartyCookiesAllowed', true),
  setting('websites.doNotTrackEnabled', false),
  setting('websites.protectedContentEnabled', true),
]

/** Whether an extension with these permissions has a part of `chrome`. */
export function hasNamespace(
  namespace: ExtensionNamespace,
  permissions: readonly string[],
): boolean {
  return (
    namespace.permissions === undefined ||
    namespace.permissions.some((permission) => permissions.includes(permission))
  )
}

/** The part of `chrome` that a method or an event, such as `storage.sync.get`, belongs to. */
export function namespaceOf(name: string): ExtensionNamespace | undefined {
  const end = name.lastIndexOf('.')
  const member = name.slice(end + 1)
  return EXTENSION_NAMESPACES.find(
    ({ path, methods, events }) =>
      path === name.slice(0, end) && (methods?.includes(member) || events?.includes(member)),
  )
}

/** What a method answered, or why it failed: an error thrown over IPC would name the channel too. */
export type ApiReply = { ok: true; value: unknown } | { ok: false; message: string }

/** The messages between the main process and the extensions' pages and service workers. */
export const ExtensionMessage = {
  /** Extension → main: calls a method, by its name under `chrome`, with its arguments (`ApiReply`). */
  call: 'hoot-extension:call',
  /** Extension → main: whether anything there listens to an event, by its name. */
  listen: 'hoot-extension:listen',
  /** Main → extension: an event, with its arguments, and a token when `heard` is to give it back. */
  event: 'hoot-extension:event',
  /** Extension → main: the event with this token arrived. */
  heard: 'hoot-extension:heard',
  /** Extension → main: its blocking rules are in effect. */
  rulesReady: 'hoot-extension:rules-ready',
} as const
