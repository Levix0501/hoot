import { parts } from './parts'

const sessions = (count: number): string => (count === 1 ? '1 session' : `${count} sessions`)

/** What the interface says in English, which every other language says too (see `Messages`). */
export const en = {
  /** What several parts of the interface say. */
  common: {
    cancel: 'Cancel',
    save: 'Save',
    close: 'Close',
    delete: 'Delete',
    remove: 'Remove',
    undo: 'Undo',
    advanced: 'Advanced',
    agent: 'Agent',
    project: 'Project',
    title: 'Title',
    name: 'Name',
    noProject: 'No project',
    noAgents: 'No agents',
    noMatches: 'No matches.',
    checking: 'Checking…',
    loading: 'Loading',
    notifications: 'Notifications',
    copyPath: 'Copy Path',
    revealIn: (app: string) => `Reveal in ${app}`,
    newSession: 'New Session',
    newWorktree: 'New Worktree…',
    setUpAgent: 'Set up an Agent…',
    setUpAgentFirst: 'Set up an agent first.',
    agentIs: (agent: string) => `Agent: ${agent}`,
    projectIs: (project: string) => `Project: ${project}`,
    moreActions: (name: string) => `More actions for ${name}`,
    newSessionIn: (name: string) => `New session in ${name}`,
    couldNotStartSession: 'Could not start a session.',
    fullStop: '.',
    /** What goes between two sentences. */
    sentenceGap: ' ',
    /** What goes between the parts of a sentence. */
    comma: ', ',
    /** What goes between the names of a list. */
    listComma: ', ',
    /** What a screen reader says of a thing as it is dragged. */
    dragging: {
      role: 'sortable',
      howTo:
        'To pick up a draggable item, press the space bar. While dragging, use the arrow keys to move the item. Press space again to drop the item in its new position, or press escape to cancel.',
      pickedUp: (name: string) => `Picked up ${name}.`,
      movedOver: (name: string, place: string) => `${name} was moved over ${place}.`,
      dropped: (name: string) => `${name} was dropped.`,
      canceled: (name: string) => `Dragging was cancelled. ${name} was dropped.`,
    },
  },

  /** What the system calls its own programs and places. */
  system: {
    finder: 'Finder',
    fileExplorer: 'File Explorer',
    trash: 'Trash',
    recycleBin: 'Recycle Bin',
    thisMac: 'This Mac',
    thisPc: 'This PC',
    thisComputer: 'This Computer',
  },

  /** How long ago something was, where there is room for little. */
  time: {
    now: 'now',
    minutes: (count: number) => `${count}m`,
    hours: (count: number) => `${count}h`,
    days: (count: number) => `${count}d`,
  },

  /** The menu bar. */
  menu: {
    about: 'About Hoot',
    checkForUpdates: 'Check for Updates…',
    settings: 'Settings…',
    services: 'Services',
    hide: 'Hide Hoot',
    hideOthers: 'Hide Others',
    showAll: 'Show All',
    quit: 'Quit Hoot',
    endSessionsAndQuit: 'End All Sessions and Quit',
    file: 'File',
    addProject: 'Create Project…',
    newTab: 'New Tab',
    splitRight: 'Split Right',
    splitDown: 'Split Down',
    closeTab: 'Close Tab',
    edit: 'Edit',
    undo: 'Undo',
    redo: 'Redo',
    cut: 'Cut',
    copy: 'Copy',
    paste: 'Paste',
    pasteAndMatchStyle: 'Paste and Match Style',
    delete: 'Delete',
    selectAll: 'Select All',
    substitutions: 'Substitutions',
    showSubstitutions: 'Show Substitutions',
    smartQuotes: 'Smart Quotes',
    smartDashes: 'Smart Dashes',
    textReplacement: 'Text Replacement',
    speech: 'Speech',
    startSpeaking: 'Start Speaking',
    stopSpeaking: 'Stop Speaking',
    view: 'View',
    reload: 'Reload',
    toggleDevTools: 'Toggle Developer Tools',
    hideSidebar: 'Hide Sidebar',
    showSidebar: 'Show Sidebar',
    hideFiles: 'Hide Files',
    showFiles: 'Show Files',
    toggleChat: 'Toggle Chat',
    toggleFullScreen: 'Toggle Full Screen',
    window: 'Window',
    minimize: 'Minimize',
    zoom: 'Zoom',
    back: 'Back',
    forward: 'Forward',
    nextSession: 'Select Next Session',
    previousSession: 'Select Previous Session',
    toggleSplitZoom: 'Toggle Split Zoom',
    selectSplit: 'Select Split',
    selectSplitAbove: 'Select Split Above',
    selectSplitBelow: 'Select Split Below',
    selectSplitLeft: 'Select Split Left',
    selectSplitRight: 'Select Split Right',
    resizeSplit: 'Resize Split',
    equalizeSplits: 'Equalize Splits',
    moveDividerUp: 'Move Divider Up',
    moveDividerDown: 'Move Divider Down',
    moveDividerLeft: 'Move Divider Left',
    moveDividerRight: 'Move Divider Right',
    bringAllToFront: 'Bring All to Front',
  },

  /** The window's own controls. */
  window: {
    minimize: 'Minimize',
    restore: 'Restore',
    maximize: 'Maximize',
    navigation: 'Navigation',
    toggleSidebar: 'Toggle sidebar',
    showTabs: 'Show tabs',
    hideTabs: 'Hide tabs',
    enterFullView: 'Enter full view',
    exitFullView: 'Exit full view',
    restoreSplitView: 'Restore split view',
    resizeRightPanel: 'Resize right panel',
    back: 'Back',
    forward: 'Forward',
  },

  /** The sidebar. */
  sidebar: {
    label: 'Sidebar',
    resize: 'Resize sidebar',
    tasks: 'Tasks',
    scheduled: 'Scheduled',
    projects: 'Projects',
    needsYou: 'Needs you',
    settings: 'Settings',
  },

  /** The tabs of a pane. */
  tabs: {
    label: 'Tabs',
    resizePanes: 'Resize panes',
    closeOthers: 'Close Other Tabs',
    closeToTheRight: 'Close Tabs to the Right',
    closeAll: 'Close All Tabs',
    closeFile: 'Close File',
    newPage: 'New Page',
    closePage: 'Close Page',
    changes: 'Changes',
  },

  /** The page of a new tab. */
  newTab: {
    title: 'New Tab',
    browser: 'Browser',
    newMarkdown: 'New Markdown File',
    openFile: 'Open File…',
    fileNameOrPath: 'File name or path',
    noMatches: 'No matches',
    noSuchFile: 'No such file',
  },

  /** Sessions: their names, their states, and why one cannot start. */
  sessions: {
    terminal: 'Terminal',
    terminalInput: 'Terminal input',
    context: 'Context',
    memory: 'Memory',
    rename: 'Rename',
    renameMenu: 'Rename…',
    renameSession: 'Rename Session',
    sessionName: 'Session name',
    archive: 'Archive',
    archiveNamed: (name: string) => `Archive ${name}`,
    closeNamed: (name: string) => `Close ${name}`,
    none: 'No session',
    addProjectFirst: 'Create a project to get started.',
    resume: 'Resume',
    ended: 'The session has ended.',
    offline: <T>(computer: T) => parts`${computer} is offline`,
    setUpAgentOn: (computer: string) => `Set up an agent on ${computer} first.`,
    couldNotOpen: 'Could not open the session.',
    couldNotStart: (agent: string) => `Could not start ${agent}.`,
    couldNotStartTerminal: 'Could not start Terminal.',
    couldNotStartIt: (reason: string) => `Could not start the session: ${reason}`,
    couldNotStartBecause: (agent: string, reason: string) => `Could not start ${agent}: ${reason}`,
    isStarting: 'The session is starting.',
    alreadyOpen: 'The session is already open.',
    exists: 'The session already exists.',
    closedBeforeStart: 'The session was closed before it started.',
    savedSessionGone: 'The saved session no longer exists.',
    folderGone: (path: string) => `The folder no longer exists: ${path}`,
    notInstalled: (agent: string) => `${agent} is not installed. Install it on the Harnesses page.`,
    tooOld: (needed: string) => `${needed}. Update it on the Harnesses page.`,
    noIssueTo: (agent: string) => `An issue cannot be sent to ${agent}.`,
    couldNotWriteSettings: (reason: string) => `Could not write the session's settings: ${reason}`,
    couldNotWriteProvider: (reason: string) => `Could not write the session's provider: ${reason}`,
    couldNotWriteIssue: (reason: string) => `Could not write the issue's file: ${reason}`,
    couldNotStartOpenCodeChat: (reason: string) =>
      `Could not start OpenCode's conversation: ${reason}`,
    openCodeMadeNone: 'OpenCode made no conversation.',
    openCodeServerTimedOut: 'OpenCode did not start its server in time.',
    states: {
      offline: 'Offline',
      starting: 'Starting',
      working: 'Working',
      waiting: 'Waiting for you',
      done: 'Done',
      idle: 'Idle',
      error: 'Stopped by an error',
      running: 'Running',
    },
    /** How many sessions are in each state, which a screen reader says of a row that stands for them. */
    summed: {
      waiting: (count: number) => `${sessions(count)} waiting for you`,
      'ended-unexpectedly': (count: number) => `${sessions(count)} ended unexpectedly`,
      error: (count: number) => `${sessions(count)} stopped by an error`,
      ended: (count: number) => `${sessions(count)} ended`,
      done: (count: number) => `${sessions(count)} done`,
      working: (count: number) => `${sessions(count)} working`,
      starting: (count: number) => `${sessions(count)} starting`,
      offline: (count: number) => `${sessions(count)} offline`,
      idle: (count: number) => `${sessions(count)} idle`,
      running: (count: number) => `${sessions(count)} running`,
    },
    exits: {
      hostStopped: 'The terminal host stopped unexpectedly. The session has ended.',
      signal: (signal: string) => `Process terminated by signal ${signal}.`,
      code: (code: number | null) => `Process exited with code ${code ?? 'unknown'}.`,
    },
  },

  /** A session shown as a chat, over its terminal. */
  chatView: {
    chat: 'Chat',
    showChat: 'Show Chat',
    showTerminal: 'Show Terminal',
    /** Where a message is written. */
    message: 'Message',
    /** The same while the agent works. */
    messageOrStop: 'Message · Esc to stop',
    addFiles: 'Add files…',
    /** How full the context window and the computer's memory are, and what else there is to know of that. */
    usage: 'Usage',
    /** What a message that starts with a slash can become. */
    commands: 'Commands',
    /** What can be picked after an at sign in a message. */
    filesAndFolders: 'Files and folders',
    send: 'Send',
    stop: 'Stop',
    couldNotSend: 'Could not send the message.',
    /** What the message box says while Up and Down walk messages already sent. */
    history: 'History',
    historyPosition: (index: number, count: number) => `${index}/${count}`,
    historyFailed: 'Could not load earlier messages. Press Up to try again.',
    waitsInTerminal: (agent: string) => `${agent} is waiting for you in the terminal.`,
    showEarlier: 'Show earlier messages',
    /** The agent's current checklist, docked over the message box. */
    tasks: {
      title: 'Tasks',
      allDone: 'All tasks completed',
      progress: (done: number, total: number) => `${done} of ${total} tasks completed`,
      expand: 'Show task list',
      collapse: 'Hide task list',
      status: {
        open: 'Pending',
        now: 'In progress',
        done: 'Completed',
        dropped: 'Skipped',
      },
    },
    /** What the agent is doing, to `what`: a command, a file, what it looks for or the like. */
    doing: {
      run: <T>(what: T) => parts`Run ${what}`,
      read: <T>(what: T) => parts`Read ${what}`,
      edit: <T>(what: T) => parts`Edit ${what}`,
      create: <T>(what: T) => parts`Create ${what}`,
      delete: <T>(what: T) => parts`Delete ${what}`,
      search: <T>(what: T) => parts`Search for ${what}`,
      fetch: <T>(what: T) => parts`Fetch ${what}`,
      skill: <T>(what: T) => parts`Use the skill ${what}`,
      script: 'Run a script',
      todos: 'Update the to-do list',
      readTodos: 'Read the to-do list',
    },
    /** What it did, likewise. */
    did: {
      run: <T>(what: T) => parts`Ran ${what}`,
      read: <T>(what: T) => parts`Read ${what}`,
      edit: <T>(what: T) => parts`Edited ${what}`,
      create: <T>(what: T) => parts`Created ${what}`,
      delete: <T>(what: T) => parts`Deleted ${what}`,
      search: <T>(what: T) => parts`Searched for ${what}`,
      fetch: <T>(what: T) => parts`Fetched ${what}`,
      skill: <T>(what: T) => parts`Used the skill ${what}`,
      script: 'Ran a script',
      todos: 'Updated the to-do list',
      readTodos: 'Read the to-do list',
    },
    /** What it is to do, before it wrote to what. */
    starts: {
      run: 'Run a command',
      read: 'Read a file',
      edit: 'Edit a file',
      delete: 'Delete a file',
      search: 'Search',
      fetch: 'Fetch a page',
    },
    /** What it did so many times in all. */
    times: {
      run: (count: number) => (count === 1 ? 'Ran a command' : `Ran ${count} commands`),
      agent: (count: number) => (count === 1 ? 'Started a subagent' : `Started ${count} subagents`),
      search: (count: number) => (count === 1 ? 'Searched once' : `Searched ${count} times`),
      fetch: (count: number) => (count === 1 ? 'Fetched a page' : `Fetched ${count} pages`),
      other: (count: number) => (count === 1 ? 'Used a tool' : `Used ${count} tools`),
    },
    /** Files it did something to: some by their names, and how many others. */
    andMore: <T>(names: T, count: number) => parts`${names} and ${count} more`,
    betweenNames: ', ',
    /** What stands before what it thinks, and thought. */
    thinks: 'Thinking',
    thought: 'Thought',
    thoughtFor: (time: string) => `Thought for ${time}`,
    /** What stands before what a subagent is to do. */
    subagent: 'Subagent',
    /** How many tools a subagent called, on its card. */
    subagentTools: (count: number) => (count === 1 ? '1 tool' : `${count} tools`),
    /** Returns from a subagent's view to the main conversation. */
    back: 'Back',
    /** Labels for known built-in subagent roles; custom agent names are shown verbatim. */
    subagentRoles: {
      general: 'General',
      explore: 'Explore',
      plan: 'Plan',
      fork: 'Fork',
      research: 'Research',
      worker: 'Worker',
      guide: 'Guide',
      statusline: 'Statusline',
    },
    /** How many of its steps are done, or failed. */
    done: (count: number) => `${count} done`,
    failures: (count: number) => `${count} failed`,
    collapse: 'Collapse',
    /** What the agent is at, beside how long its turn takes. */
    now: {
      working: 'Working',
      thinking: 'Thinking',
      /** How long a thought is so far, about; `count` is such as `650` or `3.1k`. */
      tokens: (count: string) => `${count} tokens`,
      writing: 'Writing',
      searching: 'Searching',
      compacting: 'Compacting the conversation',
      running: (count: number) => (count === 1 ? 'Running a command' : `Running ${count} commands`),
      reading: (count: number) => (count === 1 ? 'Reading a file' : `Reading ${count} files`),
      editing: (count: number) => (count === 1 ? 'Editing a file' : `Editing ${count} files`),
      fetching: (count: number) => (count === 1 ? 'Fetching a page' : `Fetching ${count} pages`),
      awaitsApproval: 'Waiting for your approval',
      awaitsAnswer: 'Waiting for your answer',
      awaitsTasks: 'Waiting for background tasks',
      awaitsModel: 'Waiting for the model',
      /** Said after that. */
      waitedFor: (time: string) => `${time} so far`,
      /** Nothing has come of the model for long since the last it wrote, or thought. */
      prepares: 'Preparing the next step',
      /** Said after that. */
      silentFor: (time: string) => `nothing new for ${time}`,
    },
    /** How long a turn took that is over. */
    took: (time: string) => `Took ${time}`,
    /** Summary card listing files changed during a single assistant turn. */
    turnChanges: {
      editedFiles: (count: number) => (count === 1 ? 'Edited 1 file' : `Edited ${count} files`),
      editedFile: (name: string) => `Edited ${name}`,
      createdFile: (name: string) => `Created ${name}`,
      deletedFile: (name: string) => `Deleted ${name}`,
      viewChanges: 'View changes',
      openFile: 'Open file',
      showMoreFiles: (count: number) =>
        count === 1 ? 'Show 1 more file' : `Show ${count} more files`,
      collapseFiles: 'Collapse files',
    },
    /** What became of something in the background, before what that is, or before what it told. */
    background: {
      done: 'Background task ended',
      failed: 'Background task failed',
      stopped: 'Background task stopped',
      running: 'Background task reported',
    },
    /** What there is to see of a step once it is opened. */
    card: {
      /** What a command printed; what a tool was given, and what it gave back. */
      output: 'Output',
      given: 'Input',
      result: 'Result',
      /** What a subagent was asked, and what it answered. */
      task: 'Task',
      answer: 'Answer',
      exitCode: (code: number) => `exit code ${code}`,
      noOutput: 'No output',
      /** Of a search that found nothing. */
      noResults: 'No results',
      awaitsOutput: 'Waiting for output…',
      openInTerminal: 'Open in Terminal',
      copyCommand: 'Copy Command',
      /** Said where the terminal's shell would have run each line of it at once. */
      commandCopied: 'The command is copied. Paste it into the terminal.',
    },
    /** What can be done with a picture of the conversation. */
    picture: {
      addToMessage: 'Add to Message',
      copy: 'Copy Image',
      saveAs: 'Save As…',
      previous: 'Previous Image',
      next: 'Next Image',
      zoomIn: 'Zoom In',
      zoomOut: 'Zoom Out',
      actualSize: 'Actual Size',
      /** As large as the window has room for. */
      fit: 'Zoom to Fit',
      /** What one without a name is saved as. */
      unnamed: 'Image',
      couldNotCopy: 'Could not copy the image.',
      couldNotSave: 'Could not save the image.',
    },
    /** What can be done with a file that the agent names. */
    file: {
      openInApp: 'Open in Default App',
      /** For the file of a web page. */
      preview: 'Preview on the Right',
      couldNotOpen: (name: string) => `Could not open “${name}”.`,
    },
    /** What can be done with a link to a page. */
    link: {
      open: 'Open in Default Browser',
      openHere: 'Open on the Right',
      copy: 'Copy Link',
      copyAsMarkdown: 'Copy as Markdown',
    },
    /** What can be done with a table. */
    table: {
      enlarge: 'Enlarge',
      downloadCsv: 'Download CSV',
      /** What a table is called that is shown large, or saved. */
      unnamed: 'Table',
      couldNotSave: 'Could not save the table.',
    },
    /** What can be done with a Mermaid diagram. */
    diagram: {
      title: 'Mermaid',
      showCode: 'Show code',
      showDiagram: 'Show diagram',
      enlarge: 'Enlarge',
      downloadSvg: 'Download SVG',
      /** What a diagram is called that is shown large, or saved. */
      unnamed: 'Diagram',
      /** Said in the card header when the diagram syntax could not be rendered. */
      invalid: 'Could not render diagram',
      couldNotSave: 'Could not save the diagram.',
    },
    /** The kinds of quotes that stand out from the text, as GitHub's Markdown has them. */
    callouts: {
      note: 'Note',
      tip: 'Tip',
      important: 'Important',
      warning: 'Warning',
      caution: 'Caution',
    },
    /** What the agent thought, in the language of the interface. */
    translation: {
      translate: 'Translate',
      /** What shows of the two: what the agent wrote, or that in the other language. */
      original: 'Original',
      translated: 'Translation',
      /** Who translated it: an agent and its model. */
      by: (who: string) => `Translated by ${who}`,
      couldNot: 'Could not translate this.',
    },
    /** Looking for text in a conversation, from its floating find bar. */
    find: {
      label: 'Find in chat',
      placeholder: 'Find in chat',
      count: (index: number, total: number, capped: boolean) =>
        capped ? `${index}/${total}+` : `${index}/${total}`,
      noMatches: 'No matches',
      previous: 'Previous match',
      next: 'Next match',
      earlierNotSearched: 'Earlier messages not searched',
      loadEarlier: 'Load earlier',
      earlierFailed: 'Could not load earlier messages.',
    },
    toLatest: 'Scroll to the end',
    /** Puts the selected text of what the agent wrote in the message box. */
    quote: 'Quote',
    /** Goes to the passage a quote is of. */
    showQuote: 'Show quoted text',
    /** Takes a quote out of the message being written. */
    removeQuote: 'Remove quote',
    /** What goes from one of the user's messages to another. */
    yourMessages: 'Your messages',
    /** Under one of them: puts it in the message box, and takes the chat back to before it. */
    rewind: 'Rewind to here',
    /** What comes of that. */
    rewindNote: 'Takes this message and everything after it out of the conversation.',
    /** The same, while the agent is at work. */
    rewindStops: (agent: string) =>
      `Stops ${agent} and takes this message and everything after it out of the conversation.`,
    /** Where that message was: has all of it back. */
    undoRewind: 'Undo rewind',
    /** All of it is back, as another message came, such as one from the user's phone. */
    rewindUndone: 'The rewind was undone, as a new message came in.',
    /** The messages that wait for the agent to read them. */
    queued: 'Queued messages',
    /** To the box messages are written in. */
    takeBack: 'Take back and edit',
    sendNow: 'Send now',
    couldNotSendNow: 'Could not send that message into this turn.',
    failed: 'Failed',
    /** The user stopped the agent. */
    stopped: 'Interrupted',
    /** The agent summed up what came before, to go on from. */
    compacted: 'Conversation compacted',
    allow: 'Allow',
    allowAlways: <T>(these: T) => parts`Always allow ${these}`,
    allowInSession: <T>(these: T) => parts`Allow ${these} in this session`,
    allowEdits: 'Allow all edits in this session',
    deny: 'Deny',
    /** An answer of the user's own, beside those the agent offers. */
    ownAnswer: 'Other…',
    submit: 'Submit',
    /** Goes on to the next question, or past the last. */
    nextQuestion: 'Next',
    /** Beside an answer that the agent would pick. */
    recommended: 'Recommended',
    /** In place of the answer to a question that has none. */
    unanswered: 'Not answered',
    approvePlan: 'Approve',
    approveAndSend: 'Approve and send',
    keepPlanning: 'Keep planning',
    /** What the agent means to do, as the head of that says it. */
    plan: 'Plan',
    /** Which version of a plan it is, beside `plan`. */
    planVersion: (number: number) => `Version ${number}`,
    planApproved: 'Plan approved',
    showPlan: 'Show plan',
    hidePlan: 'Hide plan',
    /** Under it, where the user writes that instead of approving it. */
    changePlan: 'Say what to change in the plan',
    editPlan: 'Edit the plan',
    /** What an agent may do without asking, as Claude Code's permission modes; the one that asks nothing is `settings.agents.yolo`. */
    modes: {
      plan: 'Plan mode',
      default: 'Manually approve edits',
      acceptEdits: 'Accept edits',
      auto: 'Auto mode',
    },
    /** What each of them, or the one that asks nothing, does. */
    modeNotes: {
      plan: 'Plans first, without editing files or running commands',
      default: 'Asks before edits and most commands',
      acceptEdits: 'Edits and deletes project files without asking',
      auto: 'Does what it judges low-risk, blocks the rest, rarely asks',
      bypassPermissions: 'Does everything without asking',
    },
    newConversation: 'New chat',
    compact: 'Compact',
    usageParts: {
      messages: 'Messages',
      tools: 'Tools',
      system: 'System prompt',
      memory: 'Memory files',
      skills: 'Skills',
      used: 'Used',
      free: 'Free',
    },
    /** The context window card opened from the tray under the message box. */
    contextBudget: {
      title: 'Context window',
      window: (size: string) => `${size} window`,
      ofTokens: (limit: string) => `of ${limit} tokens`,
      tokens: 'tokens',
      full: (percent: string) => `${percent} full`,
      remaining: (tokens: string) => `${tokens} tokens remaining`,
      windowFull: 'Context window is full',
      empty: 'No tokens used yet',
      compactHint: 'Summarize earlier messages to free space',
      ariaLabel: (used: string, limit: string) => `${used} of ${limit} tokens used`,
    },
    limitHours: (hours: number) => `${hours}h`,
    limitDays: (days: number) => `${days}d`,
    spendLimit: 'Spend',
    cost: 'Cost',
    duration: 'Duration',
    searchProjects: 'Search projects',
    newWorktree: 'New worktree',
    newWorktreeChip: 'New worktree',
    createProject: 'Create project…',
  },

  /** The archived sessions. */
  archive: {
    none: 'No archived sessions',
    archivedSession: 'Archived session',
    unarchive: 'Unarchive',
    deleteSession: 'Delete Session',
    deleteNamed: (name: string) => `Delete ${name}`,
    deleteTitle: 'Delete this session?',
    deleteBody: <T>(name: T) => parts`${name} will be removed from Hoot for good.`,
    couldNotArchive: 'Could not archive the session.',
    couldNotUnarchive: 'Could not unarchive the session.',
    couldNotDelete: 'Could not delete the session.',
  },

  /** Adding projects, and removing them. */
  projects: {
    add: 'Create Project',
    /** The dialog that creates a project. */
    new: {
      name: 'Project name',
      source: 'Source',
      localFolder: 'Local folder',
      remoteRepository: 'Remote repository',
      repositoryAddress: 'Repository address',
      changeFolder: 'Change…',
      creating: 'Creating…',
      cloning: (percent: number) => `Cloning… ${percent}%`,
      noAccess: 'This repository does not exist, or you have no access to it.',
      gitMissing: 'Git is not installed',
      installGit: 'Install',
    },
    /** The dialog that gives a project another name and icon, and what opens it. */
    edit: 'Edit Project',
    editMenu: 'Edit Project…',
    /** What picks the icon a project shows by. */
    icon: {
      change: 'Change icon',
      clear: 'Clear',
      emoji: 'Emoji',
      icons: 'Icons',
      searchEmoji: 'Search emoji',
      searchIcons: 'Search icons',
      color: 'Color',
      colors: {
        default: 'Default',
        red: 'Red',
        orange: 'Orange',
        yellow: 'Yellow',
        green: 'Green',
        blue: 'Blue',
        purple: 'Purple',
        pink: 'Pink',
      },
      /** What each icon shows. */
      names: {
        folder: 'Folder',
        dollar: 'Dollar',
        book: 'Book',
        graduation: 'Graduation cap',
        pencil: 'Pencil',
        feather: 'Quill',
        code: 'Code',
        terminal: 'Terminal',
        music: 'Music',
        popcorn: 'Popcorn',
        design: 'Design',
        palette: 'Palette',
        stethoscope: 'Stethoscope',
        medical: 'Medical',
        flower: 'Flower',
        luggage: 'Suitcase',
        chart: 'Bar chart',
        weight: 'Weight',
        dumbbell: 'Dumbbell',
        notebook: 'Notebook',
        scale: 'Scales',
        earth: 'Earth',
        plane: 'Airplane',
        globe: 'Globe',
        wrench: 'Wrench',
        paw: 'Paw print',
        flask: 'Flask',
        brain: 'Brain',
        heart: 'Heart',
        sprout: 'Sprout',
      },
      /** Unicode's groups of emoji. */
      groups: {
        smileys: 'Smileys & emotion',
        people: 'People & body',
        nature: 'Animals & nature',
        food: 'Food & drink',
        travel: 'Travel & places',
        activities: 'Activities',
        objects: 'Objects',
        symbols: 'Symbols',
        flags: 'Flags',
      },
    },
    removeFromList: 'Remove from list',
    missing: 'Missing',
    duplicate: 'This project is already in the list.',
    bare: 'Bare repositories are not supported yet.',
    unknownMainWorktree:
      'The main worktree of this repository cannot be determined, so it is not supported yet.',
    cannotOpenFolder: (reason: string) => `Cannot open the folder: ${reason}`,
    cannotOpenMainWorktree: (folder: string, reason: string) =>
      `Cannot open the main worktree ${folder}: ${reason}`,
    couldNotRemove: 'Could not remove the project.',
    closeSessionsFirst: 'Close the running sessions of this project before removing it.',
    notListed: 'The project is not in the list.',
    noLongerListed: 'This project is no longer in the list.',
    folderMissing: (folder: string) => `The project folder is missing: ${folder}`,
    notRepository: 'This project is not a Git repository, so it cannot have worktrees.',
  },

  /** Worktrees: making them, merging them, deleting them, and why one cannot be. */
  worktrees: {
    merge: 'Merge',
    review: 'Review',
    /** What a button does once a worktree is merged: its task is done, and the worktree goes. */
    done: 'Done',
    discard: 'Discard',
    delete: 'Delete Worktree',
    missing: 'Missing',
    lockedBadge: 'Locked',
    deleting: 'Deleting…',
    mergeInto: <T>(branch: T) => parts`Merge into ${branch}`,
    deleteTitle: 'Delete this worktree?',
    discardTitle: 'Discard these changes?',
    lostChanges: <T>(name: T, branch: string | null | undefined) =>
      parts`Changes in ${name} ${branch ? `not merged into ${branch}` : 'not merged'} will be lost.`,
    sessionOpen: 'This session is still open in it, and will be closed first:',
    sessionsOpen: 'These sessions are still open in it, and will be closed first:',
    removeTitle: 'Remove this worktree?',
    folderMissing: 'The folder of this worktree is missing.',
    removeNote: 'Its saved sessions are removed from Hoot too. No branch is deleted.',
    locked: <T>(reason: T) => parts`This worktree is locked: ${reason}`,
    lockedWithoutReason: 'This worktree is locked.',
    beingDeleted: 'The worktree is being deleted.',
    gone: 'The worktree no longer exists.',
    goneAt: (path: string) => `The worktree no longer exists: ${path}`,
    folderMissingAt: (folder: string) => `The folder of the worktree is missing: ${folder}`,
    noBranchAt: (path: string) => `The worktree has no branch checked out: ${path}`,
    couldNotOpen: (reason: string) => `Could not open the worktree: ${reason}`,
    couldNotCreate: 'Could not create a worktree.',
    couldNotCreateFor: (issue: string) => `Could not create a worktree for ${issue}.`,
    createdWithProblem: 'The worktree was created, but Git reported a problem.',
    branchTaken: (branch: string, repositories: string) =>
      `A branch named ${branch} already exists in ${repositories}.`,
    namesTaken: (branch: string, last: number) =>
      `Branches named ${branch} with every suffix up to -${last} exist already.`,
    invalidBranchName: 'The name is not a valid branch name.',
    notInner: (path: string, project: string) =>
      `${path} is not an inner repository of ${project}.`,
    noLocalBranch: (repository: string, branch: string) =>
      `${repository} has no local branch named ${branch}.`,
    couldNotMakeFolder: (reason: string) =>
      `Could not create the folder for the worktree: ${reason}`,
    couldNotMerge: (name: string) => `Could not merge ${name}.`,
    noAgentWorked: 'No agent has worked in the worktree.',
    couldNotRemove: 'Could not remove the worktree.',
    couldNotRemoveAt: (path: string, reason: string) => `Could not remove ${path}: ${reason}`,
    folderExists: 'The folder of the worktree exists; delete the worktree instead.',
    couldNotDeleteAt: (path: string, reason: string) => `Could not delete ${path}: ${reason}`,
    couldNotDeleteBranch: (branch: string, repository: string, reason: string) =>
      `Could not delete the branch ${branch} in ${repository}: ${reason}`,
    branchesKept: 'Some branches were not deleted.',
    couldNotUnregister: (path: string, reason: string) =>
      `Could not remove the registration of ${path}: ${reason}`,
    deleterExited: (code: number | null) =>
      `The process deleting the files exited with code ${code}.`,
    couldNotList: (repository: string) => `Could not list the worktrees of ${repository}.`,
    couldNot: {
      delete: (name: string) => `Could not delete ${name}.`,
      discard: (name: string) => `Could not discard ${name}.`,
    },
    /** Why there is no branch to start one from, for work that starts without asking. */
    noBase: {
      unborn: (project: string, branch: string) =>
        `The branch checked out in the main worktree of ${project} has no commits yet, so there is nothing to start ${branch} from.`,
      detached: (project: string, branch: string) =>
        `The main worktree of ${project} has no branch checked out (its HEAD is detached), so Hoot cannot tell which branch to start ${branch} from.`,
      nested: (repositories: string[], base: string) =>
        `Hoot cannot tell which branch to start ${repositories.join(', ')} from: ${repositories.length === 1 ? 'it has' : 'they have'} no branch named ${base}, and no branch checked out.`,
      pickInDialog:
        "Open the New Worktree dialog with the project's + button instead, and pick the base branches under Advanced.",
      branchFor: {
        issue: "the issue's branch",
        scheduledTask: "the scheduled task's branch",
      },
    },
    /** The New Worktree dialog. */
    new: {
      title: 'New worktree',
      namePlaceholder: 'Worktree name, or leave empty',
      chooseAgent: 'Choose an agent…',
      setProject: 'Set project…',
      chooseBranch: 'Choose a branch',
      chooseBase: 'Choose a base branch',
      from: (branch: string) => `From ${branch}`,
      with: (repositories: string) => `with ${repositories}`,
      base: 'Base branch',
      baseBranchOf: (repository: string) => `Base branch of ${repository}`,
      mainWorktree: 'The main worktree',
      nested: 'Nested repositories',
      nestedNote: 'Each one gets the same branch, at the same path inside the new worktree.',
      noCommits: 'No commits yet, so it cannot be included.',
      submodules: 'These submodules will not be populated; their folders stay empty:',
      looking: 'Looking for branches and inner repositories…',
      noBranch: <T>(source: T) =>
        parts`${source} has no branch checked out: pick the branch to start from.`,
      randomName: 'A random name is picked when you create it.',
      cannotSpell: 'The branch gets a random name: this one cannot be spelled in ASCII.',
      noLetters: 'The branch gets a random name: this one has no letters or digits.',
      create: 'Create worktree',
      creating: 'Creating…',
      toCreate: <T>(key: T) => parts`${key} to create`,
    },
  },

  /** The file panel, and files in tabs. */
  files: {
    togglePanel: 'Toggle files',
    resizePanel: 'Resize file panel',
    newFile: 'New File…',
    newFolder: 'New Folder…',
    /** The buttons above the file panel's tree, which are icons: their tooltips. */
    toolbar: {
      newFile: 'New File',
      newFolder: 'New Folder',
      findFile: 'Find File',
      revealFile: 'Reveal Current File',
      collapseFolders: 'Collapse All Folders',
    },
    /** What a new Markdown file is named, before its `.md`. */
    untitled: 'Untitled',
    rename: 'Rename…',
    renameFile: 'Rename File',
    delete: 'Delete…',
    moveTo: (trash: string) => `Move to ${trash}`,
    unsavedChanges: 'Unsaved changes',
    discardTitle: 'Discard your changes?',
    discardBody: <T>(name: T) =>
      parts`${name} has changes that could not be saved. Closing its tab discards them.`,
    discardChanges: 'Discard Changes',
    deleteFileTitle: 'Delete this file?',
    deleteFolderTitle: 'Delete this folder?',
    deleteItemsTitle: (count: number) => `Delete ${count} items?`,
    trashFileBody: <T>(name: T, trash: string) => parts`${name} will be moved to the ${trash}.`,
    trashFolderBody: <T>(name: T, trash: string) =>
      parts`${name} and its contents will be moved to the ${trash}.`,
    trashItemsBody: (trash: string) => `They will be moved to the ${trash}.`,
    saveFailed: (reason: string) => `Could not save this file: ${reason}`,
    tryAgain: 'Try Again',
    unsavedStay: 'Your unsaved changes stay here until you close this tab.',
    conflict:
      'This file changed on disk while you had unsaved changes. Lines marked − are only in the file on disk, lines marked + only in your changes.',
    useDisk: 'Use the File on Disk',
    keepMine: 'Keep My Changes',
    notOnDisk: 'This file is no longer on disk.',
    previewReadOnly:
      'Saving this file from its preview would write all of it again, so the preview only shows it. Edit its source instead.',
    showSource: 'Show Source',
    imageUnavailable: 'This image cannot be shown here.',
    notText: 'This file is not UTF-8 text, so it cannot be shown here.',
    tooLarge: (size: string) => `This file is too large to open here (${size}).`,
    bytes: (count: number) => `${count} bytes`,
    missing: 'This file is no longer there.',
    readFailed: (reason: string) => `This file could not be read: ${reason}`,
    picturesNotShown: (scheme: string) => `Pictures at ${scheme} addresses are not shown.`,
    notOfFolder: (path: string) => `"${path}" is not a file of the folder.`,
    notPicture: (path: string) => `"${path}" is not a picture.`,
    couldNotCreateFile: 'Could not create the file.',
    couldNotCreateFolder: 'Could not create the folder.',
    couldNotRename: (name: string) => `Could not rename "${name}".`,
    couldNotTrash: (name: string, trash: string) => `Could not move "${name}" to the ${trash}.`,
    couldNotTrashItems: (count: number, trash: string) =>
      `Could not move ${count} items to the ${trash}.`,
    movedTo: (place: string) => `Moved to "${place}"`,
    movedToTop: 'Moved to the top level',
    movedBack: 'Moved back',
    linksUpdated: (count: number) =>
      `Links in ${count} other ${count === 1 ? 'file' : 'files'} updated`,
    couldNotMove: (name: string) => `Could not move "${name}".`,
    couldNotMoveItems: (count: number) => `Could not move ${count} items.`,
    couldNotUpdateLinks: 'The links in these files could not be updated.',
    exists: (path: string) => `"${path}" already exists.`,
    gone: (path: string) => `"${path}" is no longer there.`,
    notFolder: (path: string) => `"${path}" is not a folder.`,
    notFile: (path: string) => `"${path}" is not a file.`,
    notInFolder: (path: string) => `"${path}" is not in the folder.`,
    invalidName: (name: string) => `"${name}" is not a name it can have.`,
    notFileName: (name: string) => `"${name}" is not a file name.`,
    cannotRename: (from: string, to: string) => `"${from}" cannot be named "${to}".`,
    intoItself: (name: string) => `"${name}" cannot go into itself.`,
    tooManyNamed: (name: string) => `The folder already has files named like "${name}".`,
    notOpened: 'This file was not opened in Hoot.',
    folderNotInHoot: 'This folder is no longer in Hoot.',
    /** What a diff says of itself. */
    diff: {
      unmodified: (count: number) => `${count} unmodified ${count === 1 ? 'line' : 'lines'}`,
      expandAll: 'Expand all',
      noLastLineBreak: 'No newline at end of file',
    },
    /** The bar that looks for text in a file. */
    find: {
      search: 'Search',
      none: 'No results',
      results: (count: number) => `${count} results`,
      match: (index: number, count: number) => `${index} of ${count}`,
      matchCase: 'Match Case',
      wholeWord: 'Whole Word',
      regexp: 'Regexp',
      previous: 'Previous',
      next: 'Next',
      toggleReplace: 'Toggle Replace',
      replace: 'Replace',
      replaceAll: 'Replace All',
    },
    show: {
      text: 'Show source',
      image: 'Show image',
      preview: 'Show preview',
    },
  },

  /** The browser in a tab. */
  browser: {
    address: 'Address',
    reload: 'Reload',
    stop: 'Stop',
    annotate: 'Annotate',
    inspect: 'Inspect',
    send: 'Send',
    showSession: 'Show',
    answerFirst: (session: string) => `Answer “${session}” first`,
    notReadyForNotes: (session: string) => `“${session}” is not ready for notes yet.`,
    couldNotOpen: 'The page could not be opened.',
    stopped: 'The page stopped.',
    /** The extensions browser tabs run: those that come with Hoot, and those the user has in Google Chrome. */
    extensions: {
      title: 'Extensions',
      manage: 'Manage Extensions',
      none: 'No extensions in Chrome',
      /** Why one could not be turned on. */
      gone: 'It is no longer in Chrome.',
      needsNewer: (version: string, own: string) =>
        `It needs Chrome ${version} or newer. Hoot’s browser is Chrome ${own}.`,
      couldNotTurnOn: (name: string) => `Could not turn on “${name}”.`,
      couldNotTurnOff: (name: string) => `Could not turn off “${name}”.`,
    },
    /** What Hoot draws in the page itself. */
    page: {
      addNote: 'Add a note',
      deleteNote: 'Delete Note',
      note: (number: string) => `Note ${number}`,
    },
  },

  /** The Tasks page, and the form a new task is written in there. */
  tasks: {
    whatNeedsDoing: 'What needs doing?',
    addProject: 'Create Project…',
    searchProjects: 'Search projects',
    stop: 'Stop',
    newTask: 'New task',
    branch: 'Branch',
    generate: 'Generate',
    start: 'Start',
    addToQueue: 'Add to queue',
    removeFromQueue: 'Remove from queue',
    /** The tasks in the queue, as a group of the list. */
    queued: 'Queued',
    autoStart: 'Auto-start',
    autoStartOff: 'Off',
    atATime: (count: number) => `${count} at a time`,
    work: 'Work',
    expand: 'Expand',
    notOnThisComputer: 'Not on this computer.',
    couldNotQueue: 'Could not queue the issue.',
    couldNotGenerate: 'Could not generate the title and branch.',
    couldNotChangeQueue: 'Could not change the queue.',
    notInQueue: 'The issue is no longer in the queue.',
    /** The changes of a task, to review. */
    changes: {
      none: 'No file changes',
      showFiles: 'Show files',
      hideFiles: 'Hide files',
      expandAll: 'Expand all diffs',
      collapseAll: 'Collapse all diffs',
      fileActions: 'File actions',
      expandFile: 'Expand File',
      collapseFile: 'Collapse File',
      wrap: 'Word wrap',
      binary: 'Binary',
      large: 'Too large',
      submodule: 'Submodule',
      switchTo: {
        unified: 'Switch to unified diff',
        split: 'Switch to split diff',
        auto: 'Switch to Auto diff',
      },
    },
    /** Why the agent that writes issues gave no answer. */
    writer: {
      writerGone: 'The agent that writes issues is gone. Pick another.',
      providerGone: "The agent's provider is gone.",
      noModel: "The agent's provider offers no model.",
      stillAtWork: 'The agent is still at work.',
      unreachable: 'The model cannot be reached.',
      stoppedAnswering: 'The model stopped answering.',
      couldNotAnswer: 'The model could not answer.',
      answeredNothing: 'The model answered with nothing.',
      answersNothing: 'The model keeps answering with nothing.',
      cutOff: "The model's answer was cut off.",
      notAllowed: 'The agent was not allowed to do what it tried.',
      notAllowedToRead: (path: string) => `The agent was not allowed to read ${path}.`,
      couldNotStartConversation: (agent: string) => `${agent} could not start the conversation.`,
      ended: (agent: string) => `${agent} ended.`,
      endedWithoutAnswer: (agent: string, code: number | null): string =>
        code === null ? `${agent} ended.` : `${agent} ended without an answer (${code}).`,
      couldNotWriteSettings: (reason: string) => `Could not write the agent's settings: ${reason}`,
      couldNotWriteFile: (reason: string) => `Could not write the agent's file: ${reason}`,
      serverSilent: "OpenCode's server does not answer.",
      serverAnswered: (status: number) => `OpenCode answered ${status}.`,
      noConversation: 'OpenCode did not start a conversation.',
    },
  },

  /** What an issue holds, and why one cannot be saved or started. */
  issues: {
    properties: 'Properties',
    titlePlaceholder: 'Issue title',
    description: 'Description',
    addDescription: 'Add description…',
    status: 'Status',
    statusIs: (status: string) => `Status: ${status}`,
    changeStatus: 'Change status…',
    priority: 'Priority',
    priorityIs: (priority: string) => `Priority: ${priority}`,
    setPriority: 'Set priority',
    setPriorityMenu: 'Set priority…',
    addToProject: 'Add to project',
    setProject: 'Set project…',
    couldNotAddPicture: 'Could not add the picture.',
    couldNotAddVideo: 'Could not add the video.',
    couldNotCreate: 'Could not create the issue.',
    couldNotSave: 'Could not save the issue.',
    couldNotStart: (issue: string) => `Could not start ${issue}.`,
    couldNotSend: (issue: string) => `Could not send ${issue}.`,
    queuedAgentUnusable: 'The agent it is queued for cannot be used.',
    setProjectFirst:
      "Set a Project for this issue first: its worktree is created in the issue's project.",
    gone: 'The issue no longer exists.',
    notInProject: 'The issue is no longer in this project.',
    otherComputersProject: "An issue goes only with its own computer's projects.",
    needsTitle: 'An issue needs a title.',
    couldNotGiveMedia: (reason: string) =>
      `Could not give the agent the issue's pictures and videos: ${reason}`,
    unsupportedType: (type: string) => `Files of the type "${type}" cannot be added to an issue.`,
    cannotShow: (name: string) => `"${name}" cannot be shown in an issue.`,
    notShown: (path: string) => `"${path}" is not shown.`,
    notIssueFile: (name: string) => `"${name}" is not a file of an issue.`,
    statuses: {
      todo: 'Todo',
      in_progress: 'In Progress',
      done: 'Done',
      canceled: 'Canceled',
    },
    priorities: {
      0: 'No priority',
      1: 'Urgent',
      2: 'High',
      3: 'Medium',
      4: 'Low',
    },
  },

  /** The Scheduled page: what agents do by themselves, at set times. */
  scheduled: {
    new: 'New scheduled task',
    edit: 'Edit scheduled task',
    keepEditing: 'Keep Editing',
    instructions: 'Instructions',
    create: 'Create',
    folder: 'Session folder',
    default: 'Default',
    unavailableAgent: 'Unavailable agent',
    worktree: 'Worktree',
    local: 'Local',
    noProjectOn: (computer: string) => `${computer} · No project`,
    frequency: 'Frequency',
    frequencies: {
      hourly: 'Hourly',
      daily: 'Daily',
      weekdays: 'Weekdays',
      weekly: 'Weekly',
      manual: 'Manual',
      custom: 'Custom',
    },
    weekday: 'Day of the week',
    time: 'Time',
    expression: 'Cron expression',
    invalidSchedule: 'This is not a cron expression.',
    tooOften: 'A scheduled task runs at most once an hour.',
    everyHour: 'Every hour',
    everyDay: (time: string) => `Every day at ${time}`,
    everyWeekday: (time: string) => `Weekdays at ${time}`,
    everyWeek: (day: string, time: string) => `Every ${day} at ${time}`,
    /** A day, such as "tomorrow" or "Mon, Dec 28", and a time of it. */
    dayAt: (day: string, time: string) => `${day} at ${time}`,
    nextRun: (when: string) => `Next run: ${when}`,
    search: 'Search scheduled tasks…',
    clearSearch: 'Clear search',
    clearFilters: 'Clear filters',
    filter: 'Filter',
    /** Which of the scheduled tasks the page lists. */
    filters: {
      all: 'All',
      active: 'Active',
      paused: 'Paused',
    },
    /** So many scheduled tasks, which the filter and the search leave out. */
    hidden: (count: number) => `${count} hidden`,
    sort: 'Sort',
    /** What the scheduled tasks are sorted by, beside their names. */
    byNextRun: 'Next run',
    active: 'Active',
    paused: 'Paused',
    none: 'No scheduled tasks',
    noMatches: 'No matching scheduled tasks',
    keepAwake: 'Keep this computer awake for scheduled tasks',
    runNow: 'Run now',
    pause: 'Pause',
    resume: 'Resume',
    editMenu: 'Edit',
    copyOf: (name: string) => `${name} copy`,
    deleteMenu: 'Delete…',
    deleteTitle: 'Delete this scheduled task?',
    deleteBody: <T>(name: T) => parts`${name} will be deleted permanently.`,
    /** Says after that what becomes of the sessions of its runs. */
    deleteArchives: 'Its sessions will be archived, except those still in use.',
    history: 'History',
    noRuns: 'No runs yet',
    skipped: 'Skipped: an earlier run was still going',
    couldNotCreate: 'Could not create the scheduled task.',
    couldNotSave: 'Could not save the scheduled task.',
    couldNotDelete: 'Could not delete the scheduled task.',
    couldNotRun: (name: string) => `Could not run "${name}".`,
    noAgentOn: (computer: string) => `No agent is set up on ${computer}.`,
    agentUnavailable:
      'The selected agent is unavailable. Choose another agent or edit the scheduled task.',
    gone: 'The scheduled task no longer exists.',
    needsName: 'A scheduled task needs a name.',
    needsInstructions: 'A scheduled task needs instructions.',
    needsProject: 'A scheduled task needs a project.',
  },

  /** Other computers: pairing with them, and their connections. */
  computers: {
    others: 'Other computers',
    none: 'No computers',
    addComputerButton: 'Add Computer',
    allow: 'Allow other devices to connect',
    showQrCode: 'Show QR Code',
    addComputer: 'Add computer',
    address: 'Address',
    relay: 'Relay server',
    pairingCode: 'Pairing code',
    pairingLink: 'Pairing link',
    usePairingCode: 'Use Pairing Code',
    usePairingLink: 'Use Pairing Link',
    connect: 'Connect',
    connecting: 'Connecting…',
    pair: 'Pair',
    pairAgain: (name: string) => `Pair ${name} again`,
    pairAgainMenu: 'Pair Again…',
    reconnect: 'Reconnect',
    removeComputer: 'Remove Computer',
    openSystemSettings: 'Open System Settings',
    paired: (computer: string) => `${computer} paired`,
    /** Above the computers and phones that can open this one's sessions. */
    pairedWithMac: 'Paired with this Mac',
    pairedWithPc: 'Paired with this PC',
    pairedWithComputer: 'Paired with this computer',
    gone: 'The computer is no longer added.',
    /** What a computer tells the one that connects to it. */
    notReady: 'Hoot on the other computer is not ready yet.',
    notConnected: (computer: string) => `${computer} is not connected.`,
    connectionClosed: 'The connection closed.',
    connectionToClosed: (computer: string) => `The connection to ${computer} closed.`,
    noAnswerInTime: 'The other computer did not answer in time.',
    unreadableAnswer: (computer: string) => `${computer} answered in a way this Hoot cannot read.`,
    couldNotRead: (name: string, computer: string) => `Could not read "${name}" on ${computer}.`,
    fileTooLargeToAdd: (megabytes: number) =>
      `Files larger than ${megabytes} MB cannot be added on another computer.`,
    fileTooLargeToSave: 'The file is too large to save on another computer.',
    noFreePort: 'No port was free.',
    tooMany: 'No more computers can be added.',
    states: {
      connecting: 'Connecting',
      connected: 'Connected',
      offline: 'Offline',
      unpaired: 'Unpaired',
      'update-here': 'Update Hoot here',
      'update-there': 'Update Hoot there',
    },
    pairing: {
      title: 'Pair a device',
      copyLink: 'Copy Link',
      copied: 'Copied',
      newCode: 'New Code',
      tooManyWrongCodes: 'Too many wrong codes',
      noNetwork: 'No network connection',
    },
    problems: {
      invalidAddress: 'Not an address.',
      invalidLink: 'Not a pairing link.',
      needsLocalNetwork: 'Hoot needs Local Network access.',
      unreachable: (address: string) => `Couldn’t reach ${address}.`,
      notSharing: (address: string) => `Hoot isn’t sharing at ${address}.`,
      notHoot: (address: string) => `Something other than Hoot answered at ${address}.`,
      self: 'That’s this computer.',
      updateHere: 'The other computer runs a newer Hoot. Update this one first.',
      updateThere: 'The other computer runs an older Hoot. Update it first.',
      wrongCode: 'Wrong code.',
      expired: 'This code has expired.',
      locked: 'Too many wrong codes.',
    },
  },

  /** What is wrong with an agent, or with installing it. */
  agents: {
    gone: 'The agent no longer exists.',
    needsVersion: (agent: string, version: string) => `Hoot needs ${agent} ${version} or later`,
    orLater: (version: string) => `${version} or later`,
    needsNode: 'Install needs Node.js and npm',
    needsNpmAccess: "Install needs write access to npm's folder",
    folderNotWritable: "npm's folder isn't writable",
    installNeedsNode: (versions: string) => `Install needs Node.js ${versions}`,
    versionNeedsNode: (version: string, versions: string, found: string) =>
      `${version} needs Node.js ${versions} (yours is ${found})`,
    cannotRunProvider: (agent: string, provider: string) => `${agent} cannot run ${provider}.`,
    notJsonObject: (file: string) => `${file} does not hold a JSON object.`,
    programs: {
      unknown: (command: string) =>
        `${command} is neither a program nor a command that npm or pnpm installed.`,
      nodeNotOnPath: (target: string) => `Node.js, which runs ${target}, is not on PATH.`,
    },
    /** What came of asking an agent for its version. */
    version: {
      none: 'It reported no version.',
      couldNotStart: (reason: string) => `It could not start: ${reason}`,
      timedOut: (seconds: number) => `It did not finish within ${seconds} seconds.`,
      endedBy: (signal: string) => `It was ended by ${signal}.`,
      exited: (code: number | null) => `It exited with code ${code}.`,
      ended: (codeOrSignal: number | string | null) => `It exited with ${codeOrSignal}.`,
    },
    /** What came of installing, updating or uninstalling an agent, as part of a sentence. */
    failures: {
      installer: 'the installer',
      couldNotRun: (reason: string) => `Hoot could not run it: ${reason}`,
      programDidNotRun: (name: string, reason: string) => `could not run ${name}: ${reason}`,
      didNotRun: 'it did not run',
      endedBy: (name: string, signal: string) => `${name} was ended by ${signal}`,
      exited: (name: string, code: number | null) => `${name} exited with code ${code}`,
      notInstalled: (agent: string) => `${agent} is not installed`,
      noLongerThere: (agent: string) => `${agent} is no longer there`,
      noOfficialInstaller: (agent: string) =>
        `${agent} has no official installer for this computer`,
      notWithNpm: (agent: string) => `${agent} cannot be installed with npm`,
      cannotSwitch: (agent: string) =>
        `Hoot cannot install another version of ${agent} where it is`,
      cannotUpdate: (agent: string) =>
        `Hoot cannot tell how ${agent} was installed; update it the way you installed it`,
      cannotUninstall: (agent: string) => `Hoot cannot tell how to uninstall ${agent} there`,
      notRemoved: (reason: string) => `could not remove it: ${reason}`,
      notFound: (name: string, agent: string) => `${name} finished, but ${agent} is not found`,
      noLongerFound: (name: string, agent: string) =>
        `${name} finished, but ${agent} is no longer found`,
      movedTo: (name: string, agent: string, path: string) =>
        `${name} finished, but ${agent} is now found at ${path}`,
      doesNotRun: (name: string, agent: string) => `${name} finished, but ${agent} doesn't run`,
      didNotRunBefore: (name: string, agent: string) =>
        `${name} finished, but ${agent} did not run before it`,
      otherVersion: (name: string, version: string, wanted: string) =>
        `${name} finished, but the version is ${version}, not ${wanted}`,
      sameVersion: (name: string, version: string) =>
        `${name} finished, but the version is still ${version}`,
      notNewer: (name: string, version: string, before: string) =>
        `${name} finished, but the version is ${version}, not newer than ${before}`,
      stillThere: (name: string, agent: string) => `${name} finished, but ${agent} is still there`,
    },
  },

  /** The settings, a group for each page. */
  settings: {
    back: 'Back',
    nav: {
      agents: 'Agents',
      harnesses: 'Harnesses',
      providers: 'Providers',
      skills: 'Skills',
      prompts: 'Prompts',
      computers: 'Computers',
      browser: 'Browser',
      general: 'General',
      appearance: 'Appearance',
      archive: 'Archive',
      about: 'About',
    },
    /** What the list of the pages calls its groups. */
    groups: {
      preferences: 'Preferences',
      ai: 'AI',
      other: 'Other',
    },
    /** The General page. */
    general: {
      language: 'Language',
      systemLanguage: 'System',
    },
    /** The Browser page. */
    browser: {
      allowAgents: 'Allow agents to use the browser',
    },
    /** The Agents page, and the programs the Harnesses page installs and updates. */
    agents: {
      new: 'New agent',
      installHarness: 'Install a harness',
      default: 'Default',
      yolo: 'YOLO mode',
      yoloNote: 'Agents act without asking for your approval.',
      reorder: (agent: string) => `Reorder ${agent}`,
      /** Beside the version that is installed, in the menu of versions. */
      installed: 'Installed',
      inUse: 'In use',
      install: 'Install',
      installWithNpm: 'Install with npm',
      installing: 'Installing…',
      waiting: 'Waiting…',
      updateTo: (version: string) => `Update to ${version}`,
      updateAll: 'Update all',
      updating: 'Updating…',
      updatingTo: (version: string) => `Updating to ${version}…`,
      updatingAll: 'Updating all…',
      switching: 'Switching…',
      switchingTo: (version: string) => `Switching to ${version}…`,
      backTo: (version: string) => `Back to ${version}`,
      stayOn: <T>(version: T) => parts`Stay on ${version}`,
      isOut: (version: string) => `${version} is out`,
      stable: 'Stable',
      latest: 'Latest',
      otherVersions: 'Other versions',
      unknownVersion: 'Unknown version',
      uninstall: 'Uninstall',
      uninstallTitle: (agent: string) => `Uninstall ${agent}?`,
      uninstalling: 'Uninstalling…',
      uninstallingVersion: (version: string) => `Uninstalling ${version}…`,
      sessionsWillClose: (count: number) =>
        count === 1 ? 'Its open session will close.' : `Its ${count} open sessions will close.`,
      settingsStay: 'Its settings and history stay.',
      /** What takes the place of an uninstalled copy: another one, by its version if that is known. */
      usedInstead: (version: string | null) => `${version ?? 'Another copy'} will be used instead.`,
      usedInsteadButDoesNotRun: (version: string | null) =>
        `${version ?? 'Another copy'} will be used instead, but it doesn't run.`,
      redetect: 'Re-detect',
      tryAgain: 'Try again',
      doesNotRun: "Doesn't run",
      agentDoesNotRun: (agent: string) => `${agent} doesn't run`,
      noVersion: 'Its version command printed no version.',
      needsVersion: (version: string) => `Hoot needs ${version} or later`,
      couldNotCheck: "Couldn't check for updates",
      updateElsewhere: 'Update it the way you installed it',
      couldNotInstall: (agent: string) => `Couldn't install ${agent}`,
      couldNotUpdate: (agent: string) => `Couldn't update ${agent}`,
      couldNotUninstall: (agent: string) => `Couldn't uninstall ${agent}`,
      lookUp: 'Copy the details to look it up, or to ask an agent about it.',
      copyDetails: 'Copy details',
      copied: 'Copied',
      exited: (code: number, seconds: number | null) =>
        `The command exited with code ${code}${seconds === null ? '' : ` after ${seconds} seconds`}.`,
      exitedShort: (code: number, seconds: number | null) =>
        `Exited with code ${code}${seconds === null ? '' : ` after ${seconds} s`}`,
      failed: {
        install: 'Install failed',
        update: 'Update failed',
        switch: 'Switch failed',
        uninstall: 'Uninstall failed',
      },
    },
    /** The form of one agent. */
    agent: {
      create: 'Create',
      use: 'Use this agent',
      harness: 'Harness',
      addProvider: 'Add provider…',
      notSignedIn: 'Not signed in',
      notInstalled: 'Not installed',
      notOffered: 'Not offered any more',
      model: 'Model',
      /** In place of a model that cannot be used, as its provider is gone. */
      pickAgain: 'Pick another model',
      modelMapping: 'Model mapping',
      roleModel: (role: string) => `${role} model`,
      subagentModel: 'Subagent model',
      subagent: 'Subagent',
      effort: 'Effort',
      arguments: 'Arguments',
      addArguments: 'Add arguments',
      addArgumentsPlaceholder: 'Add arguments…',
      removeArgument: (argument: string) => `Remove ${argument}`,
      command: 'Command',
      copyCommand: 'Copy command',
      copied: 'Copied',
      couldNotMake: 'Could not make the agent.',
      deleteTitle: (name: string) => `Delete “${name}”?`,
      deleteNote: 'Sessions started with it stay.',
    },
    /** The Harnesses page. */
    harnesses: {
      installed: 'Installed',
      notInstalled: 'Not installed',
    },
    providers: {
      addProvider: 'Add provider',
      addTitle: 'Add a provider',
      add: (name: string) => `Add “${name}”`,
      search: 'Search providers',
      searchShort: 'Search',
      custom: 'Custom',
      key: 'API key',
      getKey: 'Get a key',
      showKey: 'Show key',
      hideKey: 'Hide key',
      plan: 'Plan',
      region: 'Region',
      endpoint: 'Endpoint',
      addresses: 'Addresses',
      models: 'Models',
      addModel: 'Add model…',
      searchModels: 'Search models',
      searchModelsPlaceholder: 'Search models…',
      selectAll: 'Select all',
      deselectAll: 'Deselect all',
      usedBy: 'Used by',
      added: (name: string) => `${name} added`,
      deleteTitle: (name: string) => `Delete “${name}”?`,
      deleteNote: 'Its key is deleted with it.',
      deleteInUse: (count: number) =>
        count === 1
          ? 'An agent runs on it and will need another model.'
          : `${count} agents run on it and will need another model.`,
      gone: 'The provider no longer exists.',
      cannotRunAgent: 'The provider cannot run this agent.',
      needsName: 'A provider needs a name.',
      needsAddress: 'A provider needs an address.',
      couldNotAdd: 'Could not add the provider.',
      couldNotSave: 'Could not save the provider.',
      groups: {
        vendor: 'Vendors',
        gateway: 'Gateways',
      },
      plans: {
        payAsYouGo: 'Pay as you go',
        enterprise: 'Enterprise plan',
        china: 'China',
        global: 'Global',
        singapore: 'Singapore',
        europe: 'Europe',
      },
      own: {
        claude: 'Claude subscription',
        codex: 'ChatGPT subscription',
        opencode: 'OpenCode free models',
        antigravity: 'Google AI',
        pi: 'Pi providers',
        deepseek: 'DeepSeek account',
        grok: 'Grok account',
      },
    },
    /** The Skills page, in the words of the skills program (`npx skills`). */
    skills: {
      add: 'Add skills',
      /** Where skills are for every project. */
      global: 'Global',
      scope: 'Scope',
      agents: 'Agents',
      /** The agents that share a folder, all of them. */
      universal: 'Universal',
      source: 'Source',
      update: 'Update',
      /** Updates so many skills. */
      updateCount: (count: number) => `Update ${count}`,
      updateAvailable: 'Update available',
      removed: (name: string) => `Removed ${name}`,
      removedFrom: (name: string, project: string) => `Removed ${name} from ${project}`,
      pasteLink: 'Paste a GitHub link',
      clear: 'Clear',
      lookIn: <T>(source: T) => parts`Look for skills in ${source}`,
      noSources: 'Paste a link to a GitHub repository to see its skills.',
      search: 'Search skills',
      searchPlaceholder: 'Search skills…',
      selectAll: 'Select all',
      installed: 'Installed',
      install: 'Install',
      /** Installs two skills or more. */
      installCount: (count: number) => `Install ${count} skills`,
      couldNotRead: 'Could not read your skills.',
      couldNotInstall: (name: string) => `Could not install "${name}".`,
      /** Some of several skills, or none of them, got installed. */
      couldNotInstallAll: 'Could not install every skill.',
      couldNotUpdate: (name: string) => `Could not update "${name}".`,
      couldNotUpdateAll: 'Could not update every skill.',
      couldNotRemove: (name: string) => `Could not remove "${name}".`,
      couldNotChangeAgents: (name: string) => `Could not change which agents have "${name}".`,
      foundGone: 'The skills found are gone. Find them again.',
      folderTaken: (name: string, other: string) =>
        `"${other}" is in the folder "${name}" would go in.`,
      folderGone: 'That folder is not there anymore.',
      pathTaken: (path: string) => `Something else is at ${path}.`,
      timedOut: 'It took too long.',
      ended: (code: number | null) => `The skills program ended with code ${code}.`,
    },
    /** The prompts and skills Hoot comes with. */
    builtins: {
      description: 'Description',
      instructions: 'Instructions',
      /** Marks a prompt that was changed. */
      edited: 'Edited',
      restore: 'Restore default',
      restored: 'Default restored',
      names: {
        'issue-namer': 'Generate title and branch',
        'issue-writer': 'Write issues',
        merge: 'Merge',
      },
    },
    appearance: {
      theme: 'Theme',
      uiFont: 'Interface font',
      contentFont: 'Content font',
      codeFont: 'Code font',
      terminalFont: 'Terminal font',
      fontSize: 'Font size',
      systemFont: 'System',
      sameAsInterface: 'Same as interface',
      sameAsCode: 'Same as code',
      /** Text to see the content's font by: the start of a sentence that samples of fonts are known for. */
      contentSample: 'The quick brown fox',
      searchFonts: 'Search fonts…',
      resetFonts: 'Reset',
      themes: {
        system: 'System',
        light: 'Light',
        dark: 'Dark',
      },
    },
    about: {
      version: (version: string) => `Version ${version}`,
      releaseNotes: 'Release notes',
      reportIssue: 'Report an issue',
      updates: 'Updates',
      checkForUpdates: 'Check for Updates',
      checking: 'Checking for updates…',
      upToDate: 'Hoot is up to date.',
      available: (version: string) => `Hoot ${version} is available.`,
      updateTo: (version: string) => `Update to ${version}`,
      downloading: (version: string, percent: number) => `Downloading ${version}… ${percent}%`,
      downloadingLabel: (version: string) => `Downloading ${version}`,
      downloaded: (version: string) => `Hoot ${version} is downloaded.`,
      restarting: 'Restarting…',
      couldNotCheck: "Couldn't check for updates.",
      builtFromSource: "This Hoot was built from source, so it doesn't update itself.",
      downloadAutomatically: 'Download updates automatically',
      sessions: 'Background sessions',
      activeSessions: (count: number) =>
        count === 0
          ? 'No active sessions'
          : count === 1
            ? '1 active session'
            : `${count} active sessions`,
      runningInBackground: (active: string) => `Running in background · ${active}`,
      notRunning: 'Not running · Starts automatically with your next session.',
      stayAlive: (pid: string) => `PID ${pid} · Sessions stay alive when you close or update Hoot.`,
      stayAliveInBackground: 'Sessions stay alive in the background when you close or update Hoot.',
      startedBy: (pid: string, version: string) =>
        `PID ${pid} · Started by Hoot ${version}; upgrades automatically once sessions finish.`,
      stopOne: 'Stop Session',
      stopAll: 'Stop All Sessions',
      stopAllTitle: 'Stop All Sessions?',
      stopAllNote: (count: number) =>
        count === 1
          ? '1 session is still running. Stopping it will end its process and shut down the background host.'
          : `${count} sessions are still running. Stopping them will end their processes and shut down the background host.`,
      stopping: 'Stopping…',
      restartHost: 'Restart Host',
      environment: 'Environment',
      showDetails: 'Show details',
      hideDetails: 'Hide details',
      copy: 'Copy',
    },
  },

  /** Updating Hoot itself, outside the settings. */
  updates: {
    update: 'Update',
    updateToHoot: (version: string) => `Update to Hoot ${version}`,
    downloading: (percent: number) => `Downloading ${percent}%`,
    downloadingHoot: (version: string, percent: number) =>
      `Downloading Hoot ${version}, ${percent}%`,
    restartToUpdate: 'Restart to Update',
    restartInto: (version: string) => `Restart into Hoot ${version}`,
    restarting: 'Restarting',
    restartingInto: (version: string) => `Restarting into Hoot ${version}`,
    couldNotUpdate: 'Could not update Hoot.',
  },

  /** What Hoot asks before it quits. */
  quit: {
    title: 'Quit Hoot?',
    titleToUpdate: 'Restart to Update?',
    background: (count: number) =>
      count === 1
        ? '1 session is still running. It keeps running in the background after Hoot quits, and Hoot shows it again when it opens. To end sessions, stop them in Settings › About. Hoot tells you this once.'
        : `${count} sessions are still running. They keep running in the background after Hoot quits, and Hoot shows them again when it opens. To end sessions, stop them in Settings › About. Hoot tells you this once.`,
    sessions: (count: number, restarting: boolean) =>
      count === 1
        ? `1 session is still running. ${restarting ? 'Restarting' : 'Quitting'} will end it.`
        : `${count} sessions are still running. ${restarting ? 'Restarting' : 'Quitting'} will end them.`,
    stopsOperations: (operations: string[], restarting: boolean) =>
      `${new Intl.ListFormat('en', { type: 'conjunction' }).format(operations)}. ${restarting ? 'Restarting' : 'Quitting'} will stop ${operations.length === 1 ? 'it' : 'them'}.`,
    /** What is being done to an agent, as part of the sentence above. */
    runs: {
      install: (agent: string) => `${agent} is being installed`,
      update: (agent: string) => `${agent} is being updated`,
      switch: (agent: string) => `${agent} is being installed`,
      uninstall: (agent: string) => `${agent} is being uninstalled`,
    },
    /** What an agent waits for, as part of the sentence above. */
    waits: {
      install: (agent: string) => `${agent} is waiting to be installed`,
      update: (agent: string) => `${agent} is waiting to be updated`,
      switch: (agent: string) => `${agent} is waiting to be installed`,
      uninstall: (agent: string) => `${agent} is waiting to be uninstalled`,
    },
    quit: 'Quit',
    stopAndQuit: 'Stop and Quit',
    stopAndRestart: 'Stop and Restart',
    endAndQuit: (count: number): string =>
      count === 1 ? 'End Session and Quit' : 'End Sessions and Quit',
    endAndRestart: (count: number): string =>
      count === 1 ? 'End Session and Restart' : 'End Sessions and Restart',
  },

  /** What the editor of descriptions, prompts and Markdown files says, as notra-editor's own English does. */
  editor: {
    placeholder: {
      default: "Type '/' for commands…",
      heading1: 'Heading 1',
      heading2: 'Heading 2',
      heading3: 'Heading 3',
      heading4: 'Heading 4',
      heading5: 'Heading 5',
      heading6: 'Heading 6',
      toggle: 'Toggle',
      listItem: 'List',
      taskItem: 'To-do',
      blockquote: 'Quote',
    },
    blocks: {
      paragraph: 'Text',
      heading1: 'Heading 1',
      heading2: 'Heading 2',
      heading3: 'Heading 3',
      bulletList: 'Bulleted list',
      orderedList: 'Numbered list',
      taskList: 'To-do list',
      toggle: 'Toggle list',
      blockquote: 'Quote',
      callout: 'Callout',
      codeBlock: 'Code',
      divider: 'Divider',
      table: 'Table',
      image: 'Image',
      video: 'Video',
    },
    callout: {
      type: 'Callout type',
      note: 'Note',
      tip: 'Tip',
      important: 'Important',
      warning: 'Warning',
      caution: 'Caution',
    },
    rawBlock: {
      source: 'Source',
      frontmatter: 'Front matter',
      html: 'HTML',
      definition: 'Link definitions',
      callout: 'Callout',
      footnote: 'Footnote',
      markdown: 'Markdown',
    },
    slashMenu: {
      groups: {
        basic: 'Basic blocks',
        media: 'Media',
        advanced: 'Advanced',
      },
      noResults: 'No results',
    },
    bubbleMenu: {
      turnInto: 'Turn into',
      bold: 'Bold',
      italic: 'Italic',
      underline: 'Underline',
      strike: 'Strikethrough',
      code: 'Code',
      link: 'Link',
      color: 'Color',
    },
    link: {
      placeholder: 'Paste or type a link…',
      apply: 'Apply',
      edit: 'Edit link',
      remove: 'Remove link',
      open: 'Open link',
    },
    colors: {
      text: 'Text color',
      highlight: 'Highlight color',
      default: 'Default',
      gray: 'Gray',
      red: 'Red',
      orange: 'Orange',
      yellow: 'Yellow',
      green: 'Green',
      blue: 'Blue',
      purple: 'Purple',
      pink: 'Pink',
    },
    blockMenu: {
      drag: 'Drag to move',
      open: 'Click to open menu',
      add: 'Click to add below',
      addAbove: '{key}-click to add above',
      turnInto: 'Turn into',
      duplicate: 'Duplicate',
      delete: 'Delete',
    },
    image: {
      title: 'Add an image',
      uploadTab: 'Upload',
      linkTab: 'Link',
      upload: 'Upload image',
      uploading: 'Uploading…',
      urlPlaceholder: 'Paste the image link…',
      embed: 'Embed image',
      linkHint: 'Works with any image from the web.',
      uploadError: 'Upload failed. Please try again.',
    },
    video: {
      title: 'Add a video',
      uploadTab: 'Upload',
      linkTab: 'Link',
      upload: 'Upload video',
      uploading: 'Uploading…',
      urlPlaceholder: 'Paste the video link…',
      embed: 'Embed video',
      linkHint: 'Works with YouTube, Vimeo, Bilibili and video files on the web.',
      uploadError: 'Upload failed. Please try again.',
    },
    table: {
      addRowBefore: 'Insert row above',
      addRowAfter: 'Insert row below',
      addColumnBefore: 'Insert column left',
      addColumnAfter: 'Insert column right',
      deleteRow: 'Delete row',
      deleteColumn: 'Delete column',
      toggleHeaderRow: 'Toggle header row',
      deleteTable: 'Delete table',
    },
  },

  /** What Hoot shows instead of its window when it cannot open its database. */
  databaseError: {
    title: 'Hoot cannot open its database',
    description:
      'Your projects and their issues are kept in it. Hoot has left the file as it is: fix what went wrong, then open Hoot again.',
    quit: 'Quit',
    showIn: (app: string) => `Show in ${app}`,
    newer: (version: number, known: number) =>
      `The database is at version ${version}, and this version of Hoot knows versions up to ${known}. A newer version of Hoot may have written it.`,
  },

  /** What is wrong with running Git. What Git itself says is shown as it is. */
  git: {
    stopped: (signal: string | null) => `git was stopped (${signal ?? 'timeout'}).`,
    notFound: 'Git is not installed. Get it from https://git-scm.com.',
    exited: (code: number) => `git exited with code ${code}.`,
    noMainWorktree: 'Git did not report the main worktree.',
    notRepository: (folder: string) => `${folder} is not a Git repository.`,
  },

  /** What is wrong with the process that runs the terminals. */
  terminalHost: {
    timedOut: 'Timed out connecting to the terminal host.',
    didNotStart: (reason: string) => `The terminal host did not start in time: ${reason}`,
    incompatible: (host: number, hoot: number) =>
      `A background terminal host (protocol v${host}) is incompatible with this Hoot (protocol v${hoot}).`,
    noSecret: 'The terminal host has not noted its secret.',
    disconnected: 'Disconnected from the terminal host.',
    closed: 'The terminal host closed the connection.',
  },

  /** What only the phone app says. */
  phone: {
    name: 'Phone',
    whereToPair: 'On your computer, open Hoot\nand go to Settings › Computers.',
    scanQrCode: 'Scan QR Code',
    otherWays: 'Other Ways to Connect',
    needsLocalNetwork: 'Needs Local Network access',
    removeMenu: (computer: string) => `Remove ${computer}…`,
    removeTitle: (computer: string) => `Remove ${computer}?`,
    setUpAgentOn: (computer: string) => `Set up an agent on ${computer}.`,
    updateHootOn: (computer: string) => `Update Hoot on ${computer}.`,
    updateHere: 'The computer runs a newer Hoot. Update this app first.',
    updateThere: 'The computer runs an older Hoot. Update it first.',
    isOffline: (computer: string) => `${computer} is offline.`,
    noAnswerInTime: 'The computer did not answer in time.',
    noAnswer: 'The computer gave no answer it can read.',
    noReason: 'The computer did not say what went wrong.',
    sessionGone: 'The session is gone.',
    issueGone: 'The issue is gone.',
    agentStarting: 'The agent is starting.',
    couldNotStartAgent: 'Could not start the agent.',
    couldNotAddIssue: 'Could not add the issue.',
    couldNotQueue: 'Could not add the issue to the queue.',
    chatUnavailable: (computer: string) => `Open this session in Hoot on ${computer}.`,
    waitsOnComputer: (agent: string, computer: string) =>
      `${agent} is waiting for you on ${computer}.`,
  },
}
