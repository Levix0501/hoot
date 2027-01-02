# Queue a follow-up, or send it now

While an agent is working, Enter in the session chat queues the message. The stacked cards above the box keep their current look. Each queued message that can be taken back also has **Send now**, which puts that message into the turn that is running. The message box and its round Send / Stop button stay as they are.

This document is the implementation spec. Follow it as written. Do not add neighbouring features (a Send now control in the message box, a queue/steer settings switch, find-in-chat, prompt stash, phone-app queue actions).

The working tree may still hold a design preview (`SteerDesignPicker`, `steer-design-store`, extra card layouts). Reuse the stacked-card Send now control from that preview if it is there. The finished change has only the stacked cards, and none of the preview harness.

## Goal

From a session chat the user can:

1. Write a follow-up while the agent works and press Enter (or the Send button). The message waits on the stacked cards. The agent does not read it until the turn ends, unless the user sends it now.
2. Hover or focus the cards, as today, and press **Send now** on one queued message. That message goes into the turn that is running. The others stay queued.
3. Take a queued message back to edit, or delete it, as today.
4. With the box empty and a turn running, still stop the turn with the round button or Escape.

The agent keeps working when a message is queued. Send now does not stop the turn when the tool can take a message into the turn that is running.

## Scope

In scope:

- Desktop session chat (`ChatView` → `WaitingMessages` and `Composer`).
- Every harness that already has a chat view: Claude Code, Codex, OpenCode, Antigravity, Pi, DeepSeek Harness, Grok Build.
- The host send path those chats use, including a remote window.

Out of scope:

- New-session composer (`new-session.tsx`). That box has no turn yet.
- Plan-reply field (`plan-reply.tsx`).
- Phone apps. They keep calling send as they do now (see API).
- Changing rewind, prompt history, ask cards, or the Stop button.
- A settings switch for queue versus steer.
- Marking a steered message in the conversation.

## Current code the change sits on

| Piece         | Where                                    | What matters                                                                                                                                                                                                                                                                            |
| ------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stacked cards | `waiting-messages.tsx` `WaitingMessages` | First message shows; hover or focus opens the rest. `canGo` rows have take-back and delete. Actions hide until the stack is open.                                                                                                                                                       |
| Waiting list  | `chat-view-store.ts` `waitingMessages`   | `content.queued`, minus those being taken back, then sending messages that `waits`. `canGo` is false for a message still on its way.                                                                                                                                                    |
| Send          | `sendChatMessage`                        | Clears the draft, marks `waits` when `status !== 'idle'` (unless the text answers an ask), then `sendChatViewMessage`.                                                                                                                                                                  |
| Composer      | `composer.tsx` `MessageBox`              | Enter sends. Empty box while `works`: the round button is Stop. No Ctrl/Cmd+Enter handler today.                                                                                                                                                                                        |
| Take back     | `takeBackMessage`                        | Hides the message at once, then `retractChatViewMessage`. Edit puts the text in the box.                                                                                                                                                                                                |
| Host send     | `SessionChats.send`                      | One path per harness. Pi and DeepSeek steer into a running turn. Claude Code queues in its own terminal. Codex calls `turn/start` and keeps the message when Codex says the turn cannot be steered. Grok and Antigravity hold the message until the turn ends. OpenCode posts `prompt`. |
| Retract       | `SessionChats.retract`                   | Last queued message with that text. Claude Code gives the whole queue back and re-enters the rest.                                                                                                                                                                                      |

`WaitingMessages` is only mounted from the session chat and, in the design preview, from the new-session page. Production keeps it on the session chat alone.

## Chosen cards

Keep Hoot's stacked cards: same `ROW`, `TUCK`, `PEEK`, `NARROWER`, hover delays, open-on-focus, `+N` on the first row while shut, at most eight rows then scroll.

On each open row with `canGo`, the actions are, left to right:

1. **Send now** — `FlashIcon`, `SymbolButton`, tooltip and `aria-label` from `chatView.sendNow`. `data-testid="chat-send-now"`.
2. Take back and edit — unchanged (`chatView.takeBack`, `chat-take-back`).
3. Delete — unchanged (`common.delete`, `chat-drop-waiting`).

Show Send now only when the message `canGo` and a turn is running. A message still on its way has no actions, as today. While the stack is shut, the actions stay hidden, as take-back and delete do today.

Do not add a heading, a written-out "Send now" label, a count-only rest state, or a second row layout.

The message box is unchanged: same placeholder, same round button, Send when there is text, Stop when the box is empty and a turn is running. No Send now control in the box.

## What Enter does

Session composer only.

| State                                          | Enter / Send button                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------- |
| Agent idle, box has text                       | Send as today. The agent starts a turn.                             |
| Turn running, box has text                     | Queue. The message appears on the cards.                            |
| Turn running, box empty                        | The button is Stop, as today. Enter does nothing.                   |
| Text answers an ask (`asks[0].agent === null`) | Unchanged: the agent goes on with that text at once.                |
| Rewind is waiting                              | Unchanged: rewind first, then send. That send starts the next turn. |

`sendChatMessage` grows a last argument `how: 'queue' | 'steer' = 'now'`. `'now'` is today's send, so plan-reply and any other caller stay as they are. The session composer passes `'queue'` when `view.content.turn !== null` and the text is not an ask answer; otherwise it passes `'now'`.

A queued send still shows at once (`sending` with `waits: true`) and still uses `sendChatViewMessage`, with the new mode (see API).

While a turn is running, Pi, DeepSeek, Codex and OpenCode must stop taking a normal send into that turn. They hold it until the turn ends, the same way Grok and Antigravity already hold. Claude Code already queues.

## Send now

`sendWaitingNow(sessionId, text)` in `chat-view-store.ts`:

1. Ignore a message that is not in `waitingMessages` with `canGo`.
2. Hide it from the cards at once, the same way take-back does (`retracted`).
3. Call `steerChatViewMessage(sessionId, text)`.
4. If the host returns the message to the queue, drop it from `retracted` so the card shows again.
5. If the host cannot find it (the agent read it first), leave it gone, as take-back does when retract fails because the message was read.

Send now on a message that is not the first in the queue still sends that message. The others keep their order.

If the turn has already ended, Send now is a normal send of that queued text: take it out of the queue and deliver it, which starts the next turn.

Slash commands that a tool only runs between turns stay queued. Send now on such a command does nothing and leaves it on the card. Commands the tool can run during a turn follow the same Send now path as text.

### Keys

Ignore the event while `composes(event)`.

In the session message box, Ctrl+Enter on Windows and Linux, and Cmd+Enter on macOS:

- Box has text, turn running: send that draft now (`how: 'steer'`), clear the box. Do not queue it.
- Box empty, turn running, at least one `canGo` queued message: Send now on the first such message.
- Agent idle: same as Enter.

Shift+Enter still starts a new line. The open slash or `@` menu still takes Enter first. Ask-card keys stay as they are.

Do not add a shortcut hint on the round button. The Send now tooltip may show the shortcut with the existing `SymbolButton` `keys` prop, using `modLabel()` from `shortcuts.ts`.

## API

Keep `sendChatViewMessage(sessionId, text)` as it is. Add an optional third argument `'now' | 'queue' | 'steer'`. Omitted means `'now'`, which is today's behaviour, so phone apps and older remote clients do not change.

Add `steerChatViewMessage(sessionId, text)`: take that queued message and put it into the turn that is running. Result: `'sent' | 'queued' | 'refused'`.

- `'sent'`: the agent has the message, or will read it in this turn.
- `'queued'`: it is still waiting (steer refused, or the command must wait).
- `'refused'`: the session cannot take it.

Wire both through `IpcChannel`, `ipc.ts`, preload / `HootApi`, `remote-protocol.ts`, `remote-host.ts`, `ChatViewHub`, and `allChats`. Validate the new send mode with zod. Unknown mode is `'now'`.

`SessionChats.send` takes the same optional mode. `SessionChats.steer(sessionId, text)` is the new method.

A plugin command `{ do: 'send', text, pictures, how?: 'queue' | 'steer' }` is enough for Pi, DeepSeek, Antigravity and Grok. Claude Code send stays "type into the terminal and Enter" for queue; steer is a separate host path (below).

## Each harness

Hold a `'queue'` send until the turn ends. Deliver a `'steer'` send, and `steer()`, into the turn that is running. Pictures stay with the text.

| Tool             | Queue while a turn runs                                                                                                                                                                                   | Send now                                                                                                                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pi               | Hold in the extension (`stage: 'held'`). Do not call `give` with `deliverAs: 'steer'`. Release held messages in order when the turn ends, as held messages already are released.                          | `deliverAs: 'steer'`.                                                                                                                                                                                                                                                |
| DeepSeek Harness | Hold in `held` even when the plugin is present. Do not `tell({ do: 'steer' })` on a normal send during a turn.                                                                                            | Existing plugin `steer`. Without the plugin, keep holding; Send now then uses the fallback below.                                                                                                                                                                    |
| Codex            | Do not call `turn/start` during a turn. Keep the message as `kept`, as Codex already does when a turn cannot be steered. Send kept messages in order when the turn ends.                                  | `turn/start` on the running thread (today's send during a turn). If Codex answers that the turn cannot be steered, leave the message queued and return `'queued'`.                                                                                                   |
| OpenCode         | Post the prompt with queue delivery, so the inbox holds it until the turn ends. Read OpenCode's current prompt/inbox API for the delivery field; tests already record `delivery: 'steer'` on inbox items. | Post with steer delivery, or the equivalent that makes the agent read it in this turn.                                                                                                                                                                               |
| Claude Code      | Unchanged: type the text and Enter. Claude Code queues it.                                                                                                                                                | Use Claude Code's way of putting a follow-up into the turn that is running, if this version has one. Take that one message out of Claude's queue first (same give-back and re-enter of the others as retract). If this version cannot steer, use the fallback below. |
| Grok Build       | Unchanged: hold while `isPrompting`.                                                                                                                                                                      | If the running Grok session can take a follow-up into the turn, do that. T3 Code documents that Grok Build can steer a turn. If this ACP session cannot, use the fallback below.                                                                                     |
| Antigravity      | Unchanged: hold while `isPrompting`.                                                                                                                                                                      | Same rule as Grok: native steer if the session has it, otherwise the fallback.                                                                                                                                                                                       |

Fallback, only when the tool cannot put a message into the turn that is running:

1. Stop the turn without giving the rest of the queue back to the composer. Today's Stop on Pi, Grok, Antigravity and DeepSeek returns unread messages to the window; Send now must not do that.
2. Send the chosen message, which starts the next turn.
3. Leave the other queued messages queued. They go after that new turn, in their order.

Do not use this fallback when native steer exists and the tool refused this particular turn (Codex compact or review). Then the message stays queued and a toast says why (`chatView.couldNotSendNow`).

A message that answers an ask is not queued and has no Send now.

## Window state

`sendChatMessage(..., 'queue')` keeps `waits: true` while a turn is running, so the message shows on the cards until `queued` or the conversation has it.

`sendChatMessage(..., 'steer')` uses `waits: false`. The message shows in the conversation as one on its way, not on the cards.

`steerChatViewMessage` does not clear the draft. The cards are the source of the text.

If steer returns `'queued'`, the card comes back and the toast uses `couldNotSendNow`. If it returns `'refused'`, same toast, and the text goes back to the box only when it came from the box (Ctrl/Cmd+Enter on a draft). A card Send now that is refused puts the text back on the card.

Prompt history already lists queued messages. Leave that as it is. Recalling a queued message still copies text; it does not send it now.

## Words

Add to `chatView` in every `src/shared/i18n/*.ts` language file (`Messages = typeof en`):

- `sendNow`: `Send now`
- `couldNotSendNow`: `Could not send that message into this turn.`

Chinese (Simplified): `立即发送` and `没能把这条消息送进当前这一轮。` Other languages translate the English.

No settings label. No change to `messageOrStop`.

## Design preview to remove

Delete, if they are still in the tree:

- `src/renderer/store/steer-design-store.ts`
- `src/renderer/lib/queue-card-design.ts`
- `src/renderer/lib/queue-card-design.test.ts`
- `src/renderer/components/chat-view/steer-design-picker.tsx`
- Preview wiring in `chat-view.tsx`, `composer.tsx`, `new-session.tsx`
- The unused card layouts in `waiting-messages.tsx` (`rows`, `panel`, `peek`)

`WaitingMessages` goes back to `sessionId` and `waiting` only. Production click handlers call `sendWaitingNow` and `takeBackMessage`.

## Suggested layout

- `waiting-messages.tsx`: stacked cards only, plus the Send now `SymbolButton`.
- `chat-view-store.ts`: `sendChatMessage` mode; `sendWaitingNow`.
- `composer.tsx`: session composer passes `'queue'` or `'steer'`; Ctrl/Cmd+Enter; new-session composer unchanged.
- Host: mode on `send`, new `steer`, per harness as in the table.
- Tests beside the files they cover: store, Codex, OpenCode, Pi, DeepSeek, Grok, Antigravity, Claude chat views, IPC.

Reuse `waitingMessages`, `takeBackMessage`, `SymbolButton`, `FlashIcon`, `picturesOf`. Do not add a second queue in the renderer.

Comments, names and the changeset stay in English. Match the surrounding comment voice: short, present tense, no "simply".

## Edge cases

| Case                                            | Result                                                                                        |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Idle, Enter                                     | Starts a turn, as today.                                                                      |
| Turn running, Enter                             | Queues. Cards show the message. Agent keeps working.                                          |
| Turn running, Send now on the first card        | That message enters the turn. Later cards stay.                                               |
| Turn running, Send now on the second of three   | The second enters the turn. The first and third stay queued, in that order.                   |
| Two queued messages with the same text          | Send now and take-back still pick the last of those that say the same, as retract does today. |
| Message still on its way                        | No Send now, no take-back, no delete.                                                         |
| Agent reads the message as Send now is pressed  | The card goes. No second copy in the conversation.                                            |
| Steer refused for this turn                     | Message stays queued. Toast. Turn keeps running.                                              |
| Tool cannot steer at all                        | Fallback: stop, send that message, keep the rest queued.                                      |
| Turn ends before Send now finishes              | The message is sent as the next turn.                                                         |
| Stop while messages are queued                  | Unchanged from today, including Pi giving unread messages back.                               |
| Ask card open, user writes instead of answering | Unchanged: that text is the answer, not a queued follow-up.                                   |
| Slash or `@` menu open                          | Menu keys win. Ctrl/Cmd+Enter does not send now while the menu is open.                       |
| Rewind waiting                                  | Unchanged.                                                                                    |
| Phone send                                      | Still `'now'`.                                                                                |
| Design preview leftover                         | Must not ship.                                                                                |

## Tests

`pnpm test` for the new unit tests, then `pnpm check`.

Cover at least:

- Session send during a turn queues; idle send does not.
- Ask-answer send during a wait is not queued.
- Send now removes that card and calls steer with that text.
- Send now on the second message leaves the first queued.
- Take-back and delete still work.
- Ctrl/Cmd+Enter with a draft during a turn steers; with an empty box it steers the first queued message.
- Composer round button is still Send or Stop; no Send now control in the box.
- Pi, DeepSeek, Codex, OpenCode, Grok and Antigravity hold a `'queue'` send during a turn and release it when the turn ends.
- Pi and DeepSeek Send now uses their steer path.
- Codex Send now calls `turn/start` during a turn; `cannot steer` leaves the message queued.
- Claude Code Enter during a turn still queues.
- Omitted send mode is still today's send.
- IPC rejects a bad session id and treats an unknown mode as `'now'`.

Existing tests that send during a turn and expect Pi or DeepSeek to steer, or Codex to call `turn/start`, must follow the new default: a bare `send` is still `'now'` and may keep the old expectation; the session chat path uses `'queue'`.

## Manual check

In `pnpm dev` or a built app, open a session chat and start a turn that lasts long enough to type:

1. Type a follow-up, Enter: the stacked cards show it. The agent does not change course yet. The round button is still Stop when the box is empty, and Send when there is text.
2. Hover the cards: Send now, take back, and delete are on the row. Send now: the agent reads that message in this turn. The card goes.
3. Queue two messages. Send now on the second: the first stays.
4. Queue a message, take it back, edit, Enter: it queues again.
5. Queue a message, Ctrl/Cmd+Enter with a new draft: the draft goes into the turn; the queued message stays.
6. Empty the box, Ctrl/Cmd+Enter: the first queued message goes into the turn.
7. Let the turn end with a message still queued: the agent reads it as the next turn, as today.
8. New-session page: no queue cards, no Send now.
9. Repeat the queue and Send now path on Pi and on Claude Code if both are at hand.

## Changeset

One file under `hoot/.changeset/`, minor, user-facing. Example:

```md
---
'hoot': minor
---

While an agent is working, Enter queues a follow-up on the stacked cards, and Send now on a card puts that message into the turn that is running.
```

## Done when

- During a turn, Enter in the session chat queues; the stacked cards look as they do now, with Send now beside take-back and delete.
- Send now puts that one message into the running turn when the tool can, and uses the fallback only when it cannot.
- The message box and its round button are unchanged.
- Idle send, ask answers, rewind, stop, take-back, delete, and prompt history still behave as they do now.
- Phone send is unchanged.
- The design preview is gone.
- i18n, tests, `pnpm check`, and the changeset are in the same change.
