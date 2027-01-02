# hoot

## 0.11.0

### Minor Changes

- [`485adae`](https://github.com/Levix0501/hoot/commit/485adae32e99ccdb57e66de3e0e76149a1ad22b4) - Agents are listed in an order you drag, by the pointer or by keys, and new sessions start with the first; one dialog makes and changes them, each with a model of any provider its harness can run, and every harness you install brings an agent by itself.

- [`c34571b`](https://github.com/Levix0501/hoot/commit/c34571b5ee42f4ee154a1aca6e553dfa3ec78f64) - Antigravity CLI sessions now run over the Agent Client Protocol (`agy acp`) and show as chats by default, with streaming thoughts, tool cards, file diffs, images, slash commands and permission approvals.

- [`e5e58ae`](https://github.com/Levix0501/hoot/commit/e5e58ae8d30f278ab41c52074e63e08af6c13f38) - Antigravity CLI's questions now show as pickable cards in the chat: choose from its options or write your own answer, and the agent goes on with what you picked.

- [`479ae81`](https://github.com/Levix0501/hoot/commit/479ae815edd0a815d1c1e70cde04a0638c86bc15) - Appearance settings show the themes as small pictures, keep the fonts of the interface and of code apart, and set their sizes on a slider.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - When something an agent left running in the background ends, fails or reports, its chat says so on a line with the command or the subagent, so that it is clear why the agent goes on.

- [`9b19e17`](https://github.com/Levix0501/hoot/commit/9b19e17cbb82aed41271f187a99f56117c8b2ae4) - The chat message box folds the branch, changes, context usage, memory and terminal toggle into a tray beneath it, lets you change models, effort and permission modes mid-session or take back waiting messages, and starts new sessions directly from the box with computer, project and branch or worktree choices above it.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - A chat moves with its agent at work: a light goes over the step it is at, which shows as soon as the agent begins to write it, and the end of the chat says what the agent is at and for how long, with about how many tokens a thought of Claude Code has so far, then how long its turn took.

- [`2f697c3`](https://github.com/Levix0501/hoot/commit/2f697c35b1a723bef7167940912ce914a65bb233) - On Windows, the installer now lets you choose the folder Hoot is installed in, and updates keep it there.

- [`e5e6285`](https://github.com/Levix0501/hoot/commit/e5e62852bff79f064b9dc4b2794d40b1c95af8b8) - A Claude Code session can be shown as a chat instead of its terminal, and back again at any moment, even while it works, with the switch below it or ⌘⇧J (Ctrl+Shift+J on Windows and Linux); it takes Claude Code 2.1.339 or later.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - In a chat, blocks of code have their language, line numbers, and buttons to copy them and to wrap their lines, commands can be opened in a terminal, tables can be shown large, copied as Markdown or saved as CSV, and callouts, task lists and pictures of this computer are drawn as such.

- [`cc8e525`](https://github.com/Levix0501/hoot/commit/cc8e525a756a231285153e156ec8e3792257b1f4) - A Codex session can be shown as a chat, too, as a Claude Code session can; it takes Codex 0.178.0 or later, and is not on Windows yet.

- [`7b21f03`](https://github.com/Levix0501/hoot/commit/7b21f0391f9ce18711abb2e582d530533f8bd7f9) - In a session chat, Up and Down in the message box recall messages you already sent, and Down past the latest brings back the draft you were writing.

- [`db43419`](https://github.com/Levix0501/hoot/commit/db434195dbf087962554f80ddca4a2dd6814ecf4) - Appearance settings have a font and a size for content as well, that is for chats, tasks, Markdown files and skills, and each font there comes with a sample of it.

- [`7493f84`](https://github.com/Levix0501/hoot/commit/7493f841c80bbb125ea4d1253ae9f5c704a5b3be) - DeepSeek Harness joins the agents: Hoot installs, updates and uninstalls it, runs it on the DeepSeek account or key it has or on your providers, and shows its sessions as chats.

- [`07531f4`](https://github.com/Levix0501/hoot/commit/07531f40c358c095a872dc6f1a2baa378f5f219c) - Type @ in the message box of a chat or a new session to name a file or a folder of the project: pick it from the list, where Tab goes into a folder, and it shows in the message by its icon and name.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - The files an agent names in a chat have their icons, show what is in them while the pointer rests on them, and open beside the chat with a click; links have the icon of their site, for which Hoot asks Google by the site's name alone.

- [`1d4dcb3`](https://github.com/Levix0501/hoot/commit/1d4dcb300d1ac7f9c8dc4e91c8cf02ad40dc340d) - Your own messages in a chat show the files they name by their icons and names as well, to look into and open, and set links, commands and code apart from the text.

- [`488d334`](https://github.com/Levix0501/hoot/commit/488d334a4b7e7e70f031d6e6d951429e33e1e092) - Press Cmd+F (Ctrl+F on Windows and Linux) in a session chat to find text across messages, code blocks, diffs, and collapsed steps, plans, and summaries.

- [`db43419`](https://github.com/Levix0501/hoot/commit/db434195dbf087962554f80ddca4a2dd6814ecf4) - Unless set otherwise, the interface is 13 pixels in size now, and code 12, the same in files, diffs and chats; they can be set from 11 to 16 and from 8 to 24.

- [`133ddf5`](https://github.com/Levix0501/hoot/commit/133ddf573da6fdfa49593d1861c1e261714b8fd6) - Settings open on a new General page, where the language is picked now.

- [`2841dce`](https://github.com/Levix0501/hoot/commit/2841dced2f81da309080e71b97ae795c144b90a8) - Point at a message of yours in a chat to see when it was sent, copy it, or take the conversation back to before it: the message goes into the message box, to be changed and sent anew, and until then a click, or ⌘Z (Ctrl+Z on Windows and Linux), has all of it back; your files stay as they are.

- [`fea7156`](https://github.com/Levix0501/hoot/commit/fea7156c5ee0ae2b236e2ca7e446383f570e2619) - Grok Build joins the agents: Hoot installs, updates and uninstalls it, runs it on the Grok account or key it has or on your providers, and shows its sessions as chats.

- [`de1a3ee`](https://github.com/Levix0501/hoot/commit/de1a3ee2deeb23eefdccc172b0b4a6415cbe7052) - Installing, updating and uninstalling Claude Code, Codex and the others has a settings page of its own, Harnesses, which also shows the providers each can run.

- [`d9837ec`](https://github.com/Levix0501/hoot/commit/d9837ecb463fbc8e3337791ed80fccc2a3f5e1e5) - Browser tabs show HTML files on this computer, with their styles, scripts and pictures: type a file's path in the address bar or paste the file there, or have an agent open it with `hoot browser open`.

- [`83facc5`](https://github.com/Levix0501/hoot/commit/83facc569080b537b04c7997b3b0b8ef5e486ebd) - Show the agent's live task checklist in a collapsible card with a segmented progress bar above the message box, updating automatically across turns and rewinds.

- [`0691764`](https://github.com/Levix0501/hoot/commit/06917642eef9006f8a47010e977e6fff4a618de9) - The window has a new look, with new colors in both appearances, and the main area lies on a card.

- [`6ab0dc0`](https://github.com/Levix0501/hoot/commit/6ab0dc07e0820747f71ca4cf7473fe1b924fef8f) - Hoot and its phone app have new icons, those of Hugeicons.

- [`8f4f452`](https://github.com/Levix0501/hoot/commit/8f4f4522128f39caa4b0841512708ef9e971bb4c) - Hovering a file name in a chat no longer shows a preview card; click the name to open the file.

- [`80a5c64`](https://github.com/Levix0501/hoot/commit/80a5c647f5daafa2dd843bb966bcb0d27b80fca1) - An OpenCode session can be shown as a chat, too, as Claude Code and Codex sessions can.

- [`b828e96`](https://github.com/Levix0501/hoot/commit/b828e96adb2aa3156c03e3a25a76ccb359233a43) - A Pi session can be shown as a chat, too, as Claude Code, Codex and OpenCode sessions can.

- [`713a526`](https://github.com/Levix0501/hoot/commit/713a526fa598d7f531adbdfa214b3d6e1d5640bd) - A chat shows the pictures the agent's tools give back, such as a screenshot it took or read, right where it got them; a click on any picture of a chat shows it large.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - The pictures of a chat show small beside the step that gave them, and large over the whole window, to zoom in, copy, save, or go through all those of the chat; a button adds one to the message box, or drag it there.

- [`b75d064`](https://github.com/Levix0501/hoot/commit/b75d064c8d5521d6b92fe2daf05ed41a396bbc62) - A plan the agent asks you to approve is part of the conversation instead of a card over it: edit it there, approve it in the permission mode you pick, or write under it what to change, and a new version shows what changed in it.

- [`ce3e95d`](https://github.com/Levix0501/hoot/commit/ce3e95df7f754a1d7e40496c300b14b3d5814cc1) - The projects' tabs and the button that adds a project left the top of the window for one list, which opens from the project's name at the top of the sidebar: type to find a project, drag them into another order, or create one.

- [`3126f1d`](https://github.com/Levix0501/hoot/commit/3126f1d60b7a9e026c6631cb6f71137243e8582e) - Providers open in the same dialog as agents, where nothing changes until you save; you can delete one while agents use it, which then ask for another model, and make an agent on one as soon as you have added it.

- [`abb9f99`](https://github.com/Levix0501/hoot/commit/abb9f99728cbe9017c9b0a056b4fd24c4d0e5141) - What the agent asks in a chat is part of the conversation instead of a card over it: go through its answers with the arrow keys and pick one with Enter, or write a message instead, and what you answered stays with each question.

- [`78f8f1b`](https://github.com/Levix0501/hoot/commit/78f8f1b15442e4c3523a6c5cdbae80c040ec13cc) - While an agent is working, Enter queues a follow-up on the stacked cards, and Send now on a card puts that message into the turn that is running.

- [`f30a0a2`](https://github.com/Levix0501/hoot/commit/f30a0a2dde8fc4a6afaf9b202e956d1f9acaa74a) - Select text in what an agent wrote in a chat to quote it in the message box; a click on a quote goes back to that text and lights it up.

- [`693afe7`](https://github.com/Levix0501/hoot/commit/693afe7ad84cb0a76005b8c75fd7601167b9d074) - The tabs beside a session can take all the room: with the new button in the window's top row, or by dragging the handle between the two far enough to the left.

- [`de7d874`](https://github.com/Levix0501/hoot/commit/de7d87418f243d32dcfc5c7ab0e87040eed851dc) - An agent's session has the left side of the window to itself, and files, web pages, changes and terminals open beside it in a right panel of tabs and split panes: drag the handle between the two to resize them.

- [`35adfa8`](https://github.com/Levix0501/hoot/commit/35adfa85b0ca54511ae6029479305727ef5eaab9) - While the tabs have all the room, the session stays at the start of the window's top row: a click on it shows it in their place, and the small button next to it puts the two side by side again.

- [`f66db6c`](https://github.com/Levix0501/hoot/commit/f66db6c87f92e0d4a28704c42fd59a4407f9edc5) - The title of an agent's session is in the window's top row, above the session, and a click on it opens the session's menu; the button at the end of the row shows and hides the tabs on the right.

- [`b520f35`](https://github.com/Levix0501/hoot/commit/b520f350fa0aa318107b5f8db220a2ee9fa03003) - The sidebar lists a project's sessions by branch: each branch is a title over its sessions, whose rows show the agent's icon without the mark of its provider, and at their end a light while there is something to tell.

- [`72b1291`](https://github.com/Levix0501/hoot/commit/72b12911af65209c93c3f0473bd716275ef1ec22) - Settings now open in a centered dialog with a maximum width instead of replacing the workspace, avoiding excessive side whitespace on wide screens.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - The steps of a chat show what they came to by their kind: all files changed at once with their names, the pages a search found as links, to-dos as a checklist, and what a subagent answered at the step that started it.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - A chat keeps what the agent does between two of its texts on one line: while it works, the step it is at, by what its command is for where it says so or else by the command it runs or the file it is about, then once it is done all that it did, such as "Read price.ts, cart.ts · Ran 3 commands", or what its command is for where it ran alone and says so; a click opens the steps, each by what its command is for where it says so, else by what it did, with its command card, changes and what came of it, the end of a long output first.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - A step of a chat opens into a card below its line, which stays where it is; what is long scrolls inside of the card, and a command can be opened in a terminal beside the chat, ready to run.

- [`b12dc10`](https://github.com/Levix0501/hoot/commit/b12dc10e351f68a2ca98a4c2e5f1ae49ba53ca65) - Subagents appear as standalone single-row cards in chats with their live status, model, tool count and elapsed time, and clicking one opens its task, steps and reply in place.

- [`32d5f42`](https://github.com/Levix0501/hoot/commit/32d5f42bd80821b327898e52ee97cfa33dfe54e8) - The tabs beside a session are in the window's top row, and the file tree is inside the page of a file, next to the file, also where the panes are split.

- [`e859d09`](https://github.com/Levix0501/hoot/commit/e859d09069661c5ac2c03d778c9265ae261f53a9) - New task, Tasks and Scheduled are no longer tabs: their rows in the sidebar open them with all the room beside it, and a click on a session brings it back with its tabs as they were.

- [`605999f`](https://github.com/Levix0501/hoot/commit/605999fb8f0403a13a8299bd5de3fc9434c36984) - Appearance settings have a font and a size for terminals as well; unless set otherwise, terminals have the font of code and stay at 14 pixels.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - A chat shows what the agent thinks among its steps, as it thinks it; Claude Code sums that up in the sessions Hoot starts, unless your own settings say whether to with `showThinkingSummaries`.

- [`2c4fffd`](https://github.com/Levix0501/hoot/commit/2c4fffd98c99074223115b2ebc42835473b7009f) - What an agent thinks in another language than that of Hoot can be translated with a button at its step, by the session's own agent and provider.

- [`cf25a66`](https://github.com/Levix0501/hoot/commit/cf25a66ce2804ea7ae568bfc063f85c0112494c1) - Each finished assistant turn that changes files now shows a summary card listing the touched files and line counts, and clicking a file jumps directly to it in Changes or the editor.

- [`eef2f96`](https://github.com/Levix0501/hoot/commit/eef2f96129a747b17996d216bce9682f946ccab7) - A chat shows what the agent warns of in its terminal, too, such as a memory file over its limit, a hook that failed or a request it is about to try again, and has what went wrong in red.

- [`391dbfc`](https://github.com/Levix0501/hoot/commit/391dbfc2345e1fa3e5ebbafa614c5ede78c98ee5) - A narrow window no longer squeezes everything it holds: the file tree makes way first, then the session or the tabs beside it, whichever is not in use, then the sidebar, and the button of each brings it back over the page or in its place.

- [`8c32010`](https://github.com/Levix0501/hoot/commit/8c32010a7523b8c1967e43ea4b91f35afec80836) - A chat with at least four of your messages has a mark for each at its left, those in sight brighter; point at one to see the message and how its answer starts, click it to go there, or drag along them.

### Patch Changes

- [`b686433`](https://github.com/Levix0501/hoot/commit/b68643301d617eee2862d3aecea60e6512ffc8ad) - Back and Forward, drawn as chevrons now, are above the right end of the sidebar, and next to its button while it is closed.

- [`d130211`](https://github.com/Levix0501/hoot/commit/d13021190855e8de046f8cc57edf02852026ad4e) - A new browser tab whose first address was stopped, or led to a download, opens the next one typed in it.

- [`9e1f739`](https://github.com/Levix0501/hoot/commit/9e1f7395de9d6f62c9ed14aaaf7a9110cda81b71) - On Windows, a Claude Code session can now be shown as a chat, with its switch between the terminal and the chat.

- [`44dd0fb`](https://github.com/Levix0501/hoot/commit/44dd0fb3bbe657b7aed934c9af35ddd04fb8be88) - A question or a dialog that opens over another one dims it, as it does the window.

- [`41b619a`](https://github.com/Levix0501/hoot/commit/41b619afd9cb2f6f27e583365385f04f4f85408e) - A browser tab says why a page could not be opened, instead of showing it blank.

- [`5ebe63a`](https://github.com/Levix0501/hoot/commit/5ebe63a52910cfd539fc71d65dd498a415ceabfb) - After you close the dialog that adds a computer, or delete an archived session, what you type no longer goes to the terminal behind the settings.

- [`50356f4`](https://github.com/Levix0501/hoot/commit/50356f40635441df2651e17e3cd30cdb430d8311) - Going from one session to another, and coming back to Hoot from another app, no longer takes up a little more memory each time.

- [`3d8b680`](https://github.com/Levix0501/hoot/commit/3d8b68009bcbadb4160d87b00f37652685ba7ab7) - In Simplified Chinese, a provider is called 供应商 instead of 提供商.

- [`d7089aa`](https://github.com/Levix0501/hoot/commit/d7089aae0c8bd75bdd7a9f8374f9f102ecef4511) - Plain text is drawn in the regular weight of its font everywhere, so that Chinese and Korean on macOS are no longer as heavy as emphasized text.

- [`f7a250b`](https://github.com/Levix0501/hoot/commit/f7a250b1b17146ae55118d022f2f024f1e967ef3) - Lists, pages, documents, code and conversations fade out at their edges as they scroll, instead of being cut off there.

- [`92e531b`](https://github.com/Levix0501/hoot/commit/92e531b27862e53b3b38963cf3e67a5493be380e) - Every scrollbar, the terminal's too, now stays in sight: a 6px pill in the middle of its room with no track, faint at rest and darker while the pointer is on it, and no wider on hover.

- [`61c7dbf`](https://github.com/Levix0501/hoot/commit/61c7dbfa9add9eb102e8cf6b42af55f596fe86de) - Every scrollbar, the terminal's too, looks the same now: it shows while something is scrolled, and grows wider while the pointer is at its track.

- [`44aca07`](https://github.com/Levix0501/hoot/commit/44aca07e7794ec747e8d8883c5c3f802cb7f9f7d) - The Computers and Browser settings take the look of the General and Appearance pages.

- [`50324f0`](https://github.com/Levix0501/hoot/commit/50324f0d1b8abe1ab3a2a1b46d7079a4775ee9ee) - Dragging the edge of the sidebar or of the file panel stays smooth beside a long document, where it used to stutter.

- [`b06bb29`](https://github.com/Levix0501/hoot/commit/b06bb29571c0b9cec8cca18155faa64c102df4b5) - Switches grow and shrink with the interface's font size, instead of their knob leaving its track.

- [`50356f4`](https://github.com/Levix0501/hoot/commit/50356f40635441df2651e17e3cd30cdb430d8311) - On macOS, the text of a new terminal no longer starts out heavier and turns thinner once you come back to it.

- [`d3661cd`](https://github.com/Levix0501/hoot/commit/d3661cdc6c03331f27a0c426147a571808a72e78) - After you click the button of a notice, what you type goes to what the button opened, instead of to where you were before.

- [`3bf82b8`](https://github.com/Levix0501/hoot/commit/3bf82b8ef45280054706649afaba5d6cf4d1698d) - Tooltips look like the menus, show as soon as the pointer is on a button everywhere, and are no longer in the way of what is under them.

- [`c372649`](https://github.com/Levix0501/hoot/commit/c37264986c7b98d60cff34154d6e5df69cb0bec6) - A browser tab whose page has no title goes by the page's address, instead of by the title of the page before it.

- [`cb09035`](https://github.com/Levix0501/hoot/commit/cb09035a5332d3af5946a803c516d36a79a93209) - The settings dialog is wider and taller on tall windows, and the pages in it keep their content in one centered column with room on each side.

- [`f38cf36`](https://github.com/Levix0501/hoot/commit/f38cf36e2a1bb6da7793fac47fc0dfd298bdb3b8) - Hoot's window opens at 1280 × 820 pixels, or smaller on a small screen, and can be made as small as 480 × 600.

## 0.10.0

### Minor Changes

- [`eff813f`](https://github.com/Levix0501/hoot/commit/eff813f35eac95d13c7f4644e72e1cc1d5a6fdc1) - Show QR Code in Settings › Computers pairs a device without turning anything on first, and Copy Link beside the code gives a link that pairs one too: paste it into the phone app, or into Add Computer on another computer.

- [`4a655c5`](https://github.com/Levix0501/hoot/commit/4a655c5bf0018df23092eec35b9130389b5455ec) - The phone app opens on how to connect it to your computer, scans the QR code with the camera all over the screen, and connects by a pasted link as well as by an address and a code.

## 0.9.0

### Minor Changes

- [`a943d47`](https://github.com/Levix0501/hoot/commit/a943d47a104377659988fc8100a569c95e3d83d8) - On macOS, the Hoot menu has Check for Updates…, which looks for a new version and shows what it found in Settings › About.

- [`773a487`](https://github.com/Levix0501/hoot/commit/773a487c22b15e8f14ad884289164a630bb0ed84) - Right-clicking any tab, those of web pages, Tasks and Scheduled included, offers to close it, the other tabs beside it, those to its right, or all of them.

- [`86b618f`](https://github.com/Levix0501/hoot/commit/86b618f2fa7bfdc0d719f58efbeedfefb3763d92) - The phone app reaches your computer from any network, without a VPN, through a relay server that you run yourself and whose address you type in Settings › Computers.

- [`656dca2`](https://github.com/Levix0501/hoot/commit/656dca2a7f73fb1bbc7e3146b66a04a690edca8d) - Hoot Translate also translates what you select in a page: a button appears beside a word or a passage in another language, and a press on it shows the translation there.

- [`3a0159d`](https://github.com/Levix0501/hoot/commit/3a0159da6c8ea86dba9897d034825aa386663c50) - Hoot downloads new versions of itself in the background, and the update button shows once it only takes a restart, which quitting Hoot does as well; Download updates automatically in Settings › About turns this off.

### Patch Changes

- [`a3be7df`](https://github.com/Levix0501/hoot/commit/a3be7df64eef1007dececb33c4f8be1054d24e19) - The file panel's head shows the project's icon, name and branch on one line, cut off at the end with an ellipsis when they do not fit.

- [`55b7597`](https://github.com/Levix0501/hoot/commit/55b7597c2527b00984a724bd2812775b36af6010) - In split panes, the keyboard and the focused pane stay together: a right click in another pane, or files dropped on a session there, focus it, and typing no longer goes into a file in another pane once you go to Tasks or a picture.

- [`7a2af7e`](https://github.com/Levix0501/hoot/commit/7a2af7eb2bd9cb0889be1adfe726ea7eeb2d7dda) - On Android, the phone app connects to your computer at once when you come back to it, instead of showing it offline for a second first.

- [`a9cb4bf`](https://github.com/Levix0501/hoot/commit/a9cb4bf853b5e6ced7691c697e6993dd40e7e441) - On Android, the phone app no longer loses the computers it paired with when two of the things it keeps about one, such as its name and its addresses, change at once.

- [`558df5d`](https://github.com/Levix0501/hoot/commit/558df5d4d93c9d2220add004888ac1872003008a) - In the phone app, each task shows the project it belongs to again.

- [`3366df8`](https://github.com/Levix0501/hoot/commit/3366df8d8d6d8a243e7775a13cdf8991e5e413b3) - Restarting Hoot to update it no longer stops to ask, the first time you do so with sessions running, whether to quit Hoot.

- [`09b4605`](https://github.com/Levix0501/hoot/commit/09b4605a5ba1aa0e51b457070de0b581e0d7b816) - When tabs are split into panes, you can tell the focused pane by its tabs: its current tab has a stronger shade, and the tabs of the other panes are paler.

- [`ac22044`](https://github.com/Levix0501/hoot/commit/ac220449d06d9e3097087479e8fab3b209416ebd) - Using the menu of a tab in another pane leaves the keyboard where it is, as the tab's close button does.

- [`3a0159d`](https://github.com/Levix0501/hoot/commit/3a0159da6c8ea86dba9897d034825aa386663c50) - Updating Hoot takes you to the newest version at once, also when it came out after Hoot had found or downloaded an earlier one.

## 0.8.0

### Minor Changes

- [`73c952a`](https://github.com/Levix0501/hoot/commit/73c952a4c826f141cbec4c0d5de21ea6d4266534) - Tasks and Scheduled list the tasks of all your projects, whichever one you are in: each names its project and, once it has an agent, the model that agent runs; completed tasks are listed by the day they were done, and queueing or starting a new task for another project leaves you where you are.

## 0.7.0

### Minor Changes

- [`92fac1b`](https://github.com/Levix0501/hoot/commit/92fac1b5acaa13e3eb6d8cc1eb597f2fb20f289d) - Hoot comes with an extension for its browser tabs, Hoot Translate: once you turn it on in Settings › Browser, it has the agent you pick translate the page you read into your language, each paragraph below its original, as you scroll.

- [`0b7836a`](https://github.com/Levix0501/hoot/commit/0b7836a442d1690eeca085c6084c4ea59fc845fe) - Routines are now Scheduled: while Hoot is open, a scheduled task starts its agent by itself every hour, every day, on weekdays, once a week or as a cron expression says, catches up on the last run it missed, and has a page with the session of each run, where you pause it or run it now; a switch keeps your computer awake for them, the routines you have stay and run only when you run them until you give them a frequency, and pinning, duplicating and picking another agent for a single run are gone.

- [`6e22807`](https://github.com/Levix0501/hoot/commit/6e2280734f663a9d657d841fe066a9088196ec93) - The sidebar lists a project's sessions in the order they were made, the oldest on top, whether or not they are in a worktree, and a session keeps its place when you close it or open it again.

### Patch Changes

- [`092af1a`](https://github.com/Levix0501/hoot/commit/092af1ac0e0aaf5c93d4e28d35ff8d90446e986a) - An Antigravity CLI agent at a high effort level generates a task's title, priority and branch in seconds, where it could think for a minute or more.

- [`ab24679`](https://github.com/Levix0501/hoot/commit/ab24679b4c58bed026d7a3ef528e70b4dca7395d) - Generating a task's title, priority and branch is faster and takes far fewer tokens, as the agent is told what to do in a few sentences.

- [`281df93`](https://github.com/Levix0501/hoot/commit/281df93c9bdb3e23bf5d8b47bf106981afcc7e5d) - The skill with which agents work with the browser tab beside their session takes less of their context: it lists its commands in a line each, and leaves the rest to `hoot browser --help`.

- [`f1a32ce`](https://github.com/Levix0501/hoot/commit/f1a32ce361ac5458ae20034d4f83124d289a7872) - Sessions in the sidebar show more of their names and branches: their rows no longer say how long ago, and the buttons that show while you point at one take only the room they need, beside its name.

- [`8ca0610`](https://github.com/Levix0501/hoot/commit/8ca061076af7caf3ece2970be165924b383cdebd) - Tasks and Scheduled open among the tabs of the worktree you are in, beside its sessions, instead of always among those of the project's own folder.

## 0.6.0

### Minor Changes

- [`44d0f52`](https://github.com/Levix0501/hoot/commit/44d0f520f8132371c86ab06b2a5ef8ba82ee8987) - Settings › Browser has a switch that keeps agents from using the browser tabs, those that already run too; it goes with the hoot-browser skill, which new sessions get while it is on.

- [`c2ef174`](https://github.com/Levix0501/hoot/commit/c2ef174fd4541a9e33c2348913d0ecd96c59da4d) - Browser tabs run the extensions you have in Google Chrome, such as Dark Reader, uBlock Origin Lite, Wappalyzer and the React and Vue developer tools: the puzzle piece at the end of their toolbar opens them, and there or in Settings › Browser you turn each on or off.

- [`c7fa681`](https://github.com/Levix0501/hoot/commit/c7fa68182c2913f2737b0ba0532b32a6a3162978) - A right click on a page in a browser tab opens a menu to go back or forward, reload, copy, paste and inspect, and ⌥⌘I, or Ctrl+Shift+I on Windows, opens the page's developer tools.

- [`89f8ac1`](https://github.com/Levix0501/hoot/commit/89f8ac17c13721eccf859cd63ca1c537180eede6) - Merge, Review and Done show in the sidebar for every worktree with something to take over, also for one you made without a task.

- [`89f8ac1`](https://github.com/Levix0501/hoot/commit/89f8ac17c13721eccf859cd63ca1c537180eede6) - Merging a task's worktree no longer makes the task done: once it is merged, Done takes the place of Merge and Review, and a click on it makes the task done and deletes the worktree.

- [`7f155f8`](https://github.com/Levix0501/hoot/commit/7f155f833f93953948eba0fe0e3646b3e3e1a8c6) - Drag files and folders into other folders in the file panel: the links and pictures in your Markdown files keep working, and Undo, or ⌘Z in the panel (Ctrl+Z on Windows and Linux), takes the move back.

- [`f2735af`](https://github.com/Levix0501/hoot/commit/f2735affe936aa406bbb95fbfe4fa993131c9b60) - The file panel has buttons above its files: New File and New Folder make one in the folder you selected or beside the file you selected, and Find File, Reveal Current File and Collapse All Folders get you around a big folder.

- [`f2735af`](https://github.com/Levix0501/hoot/commit/f2735affe936aa406bbb95fbfe4fa993131c9b60) - A new file you name without an extension in the file panel becomes a Markdown file; names that files go by without one, such as `Makefile` and `LICENSE`, stay as you type them.

- [`5b747a2`](https://github.com/Levix0501/hoot/commit/5b747a2c97f50108b5db56c27018169f8b28b03e) - A new tab offers a new Markdown file as well: a click or its number creates one in the folder and opens it in the tab's place, ready to write in.

- [`153656d`](https://github.com/Levix0501/hoot/commit/153656d361594589978fd96672a4a1f87fd52b55) - A double click on a file's tab renames the file, as Rename… in its menu does: a Markdown file is named without its `.md`, which it keeps, and you go on writing where you were.

### Patch Changes

- [`153656d`](https://github.com/Levix0501/hoot/commit/153656d361594589978fd96672a4a1f87fd52b55) - Renaming a file in the file panel selects its name without the extension, so that what you type keeps it.

## 0.5.0

### Minor Changes

- [`9094ad3`](https://github.com/Levix0501/hoot/commit/9094ad3b4ac35361bbbcca796ac1f82c5b1a7a91) - Review opens a worktree's changes in a tab of their own, beside its sessions and files, instead of a panel over the page.

- [`2815145`](https://github.com/Levix0501/hoot/commit/28151454f9cbb22f4e4e23728194c17f28e6f1ac) - The foot of the sidebar lists the sessions of every project that need you: those waiting for an answer first, then those that failed, then those that are done.

- [`15ddced`](https://github.com/Levix0501/hoot/commit/15ddced0069880439afed5d42dd9e325b5eda428) - The + after the tabs opens a new tab instead of a panel, as ⌘T does, where a click or a number picks the agent, Terminal, web page or file that opens in its place; a click on a project in the sidebar opens one too, in place of the project's own page.

- [`8ded9c9`](https://github.com/Levix0501/hoot/commit/8ded9c9eabbeba1bfb0181b9c42364e8597cfb8b) - A project's folder and each of its worktrees have a row of tabs to themselves again, so the + after the tabs always starts a session in the worktree whose tabs are shown.

- [`9e1ddc8`](https://github.com/Levix0501/hoot/commit/9e1ddc857a0fa2e141e1167f1a31f3913f4204ff) - New task and Tasks are one tab: a project's tasks are listed at the left, a line each in groups that fold, and at the right is the one you pick, with its agent's terminal, or the form to write a new one in, which stays open for the next task.

### Patch Changes

- [`56f67b3`](https://github.com/Levix0501/hoot/commit/56f67b3ec2c4c86ec37d1ab333ed9a5b4443e652) - Titles that Generate writes in Japanese end with their verb, as Japanese does, instead of starting with it and a colon.

- [`9479ce2`](https://github.com/Levix0501/hoot/commit/9479ce26feff70d3f17b1bf82f34987586e69233) - Merge works again when the agent asked to merge stopped before it was done, such as to wait for tests it left running: another press asks it once more, where nothing happened before.

- [`140b3ca`](https://github.com/Levix0501/hoot/commit/140b3cac8f1bc4e989899b2acf5620f67ef83219) - Generate reads the end of a very long description as well as its start, so what you ask for under a long log you pasted is what the title is about.

- [`5f6ab47`](https://github.com/Levix0501/hoot/commit/5f6ab47df951d37a37e78205bb39e1e4373ddab2) - On the New task page, a title that takes two or three lines no longer pushes down what is under it, so a second press on Generate no longer lands on the priority.

- [`cd7f2cf`](https://github.com/Levix0501/hoot/commit/cd7f2cf449b87ce5a42795512cbb92874de25a1a) - Esc leaves the settings again once a dropdown list on the page shown, such as that of the languages, was opened.

- [`6b1502f`](https://github.com/Levix0501/hoot/commit/6b1502fc5f0d17d826f7830ff4d938ca3a0dde5b) - The settings list their pages in three groups: General, AI and Other.

- [`fe25df3`](https://github.com/Levix0501/hoot/commit/fe25df3ebd37348cf0421904119a492294f8617d) - The settings open on Appearance, the first page of their list, each time, rather than on the page they showed last.

## 0.4.0

### Minor Changes

- [`2e5c5ef`](https://github.com/Levix0501/hoot/commit/2e5c5efae0cb13572d4f434efc46a7a824454e92) - The file panel is headed by the project and the branch its files are of, instead of the name of their folder, and its rows line up as the sidebar's do.

- [`ae2c4c9`](https://github.com/Levix0501/hoot/commit/ae2c4c93e0992fb480e64baafd15284914fcafc8) - New task in the sidebar opens a page of its own, in a tab, to write a task on: you say what needs doing, give it a title, a branch and a priority or have an agent come up with them from what you wrote, pick its project and its agent, and start it at once or add it to the queue; it takes the place of the chat and the form on the Tasks page.

- [`1f5958f`](https://github.com/Levix0501/hoot/commit/1f5958fbc3661a9573d0b2b34c4e323866d4bab6) - A project can have an icon of its own, an emoji or one of Hoot's in the color you like, which you pick as you create the project, or later with Edit Project…, where you can rename it too.

- [`2e8e203`](https://github.com/Levix0501/hoot/commit/2e8e2037d49bb534a49f71719d63c7ead2b1c124) - The sidebar lists a project's closed sessions straight away, each as a row of its own.

### Patch Changes

- [`1f5958f`](https://github.com/Levix0501/hoot/commit/1f5958fbc3661a9573d0b2b34c4e323866d4bab6) - A project without an icon shows the same plain folder everywhere, whether or not it is the one open.

- [`280518f`](https://github.com/Levix0501/hoot/commit/280518ff1d14267a8990000df1be585e5b7265e8) - What you type right after pasting or dropping a picture into a task's description or a Markdown file no longer replaces the picture.

## 0.3.0

### Minor Changes

- [`87015b1`](https://github.com/Levix0501/hoot/commit/87015b1d2d4d420628ca713bb21136404c98e42b) - Closing a session's tab leaves the session running, with its row in the sidebar to open it again, and the × of that row is what stops it.

- [`71409d4`](https://github.com/Levix0501/hoot/commit/71409d457ba0aa48106e7d6e3612f6848a5390d9) - Projects are now created in a dialog, where you pick a folder or give the address of a Git repository for Hoot to clone, and can name the project other than its folder.

- [`71409d4`](https://github.com/Levix0501/hoot/commit/71409d457ba0aa48106e7d6e3612f6848a5390d9) - A folder outside Git becomes a repository as you create its project, without a question first: Hoot adds a `.gitignore` that leaves out secrets, dependencies and build output, unless the folder has one, and makes the first commit; where Git is missing, the dialog offers to install it, and the folder becomes a repository once you need a worktree.

- [`bdb6463`](https://github.com/Levix0501/hoot/commit/bdb64631ec8b3b633c4a70e26afc30fd62c3e1fe) - A project's tab can be put away with its ×, which leaves its sessions running, and the button before the first tab finds every project by name and brings its tab back.

- [`87015b1`](https://github.com/Levix0501/hoot/commit/87015b1d2d4d420628ca713bb21136404c98e42b) - A project has one row of tabs: the sessions, files and web pages of its folder and of all its worktrees are side by side in it, and can be split beside each other.

- [`a946a95`](https://github.com/Levix0501/hoot/commit/a946a95ad2dc8d7baa7bd9d2b65426c794825995) - A project's page, its tasks and its routines open in tabs beside its sessions, and Tasks shows that project's list alone, with a button that writes a new task in its place.

- [`7c4f36e`](https://github.com/Levix0501/hoot/commit/7c4f36e78e88aa110249bd6ced788725d1894691) - Your projects are tabs across the top of the window instead of a column at its left, and Settings and the update button are at the foot of the sidebar.

- [`9b1b12e`](https://github.com/Levix0501/hoot/commit/9b1b12e508d708a4294ab0ee99a870116a50b4df) - Chats are gone: every session runs in a project, a routine without a project needs one before it runs, and the chats you had stay on disk but no longer show.

- [`a946a95`](https://github.com/Levix0501/hoot/commit/a946a95ad2dc8d7baa7bd9d2b65426c794825995) - Every session has a row of its own in the sidebar with its branch under it, however many a worktree has, and a click on the project's row opens the project's page instead of folding what is below it.

- [`67ef1f5`](https://github.com/Levix0501/hoot/commit/67ef1f54035205f93a548b81cec6a0c8d9173403) - A session's tab is its icon and its name alone: how its agent is doing shows on its row in the sidebar and on its project's tab.

### Patch Changes

- [`82d2d46`](https://github.com/Levix0501/hoot/commit/82d2d46cba0f23a0fc34a54daf0e7d51c800f4c9) - The dialogs for new worktrees, routines and pairing computers now open in the middle of the window, as all the others do.

## 0.2.0

### Minor Changes

- [`259fbdc`](https://github.com/Levix0501/hoot/commit/259fbdce4d7780688b5333e78e3eb9b697de56be) - The Tasks page lists every task: under those being worked on and queued come the ones to do, which you can add to the queue right there, and then everything done or canceled, by day.

- [`5dcb1e3`](https://github.com/Levix0501/hoot/commit/5dcb1e3b4ecd434040b8a1f0386cb4693fe5ec3a) - Hoot and its phone app now come in German, Spanish, French, Italian, Brazilian Portuguese, Russian, Turkish, Simplified and Traditional Chinese, Japanese and Korean as well as English: both follow the language of your system, and Settings › Appearance lets you pick another for Hoot on the computer.

- [`81a4fbd`](https://github.com/Levix0501/hoot/commit/81a4fbdf5a477e9b0f95cbffedd95a1967b9ee69) - Closing a project's last session or deleting its worktree no longer jumps to another project: each project has a page of its own, shown while nothing is open in it, where you start an agent, Terminal, the browser or a new worktree, or open one of its last sessions again.

- [`21c74b9`](https://github.com/Levix0501/hoot/commit/21c74b96f908f44533ded4c3fe1a033133f28a0f) - The projects in the sidebar's left column can be dragged into another order, which Hoot keeps and uses wherever it lists projects.

- [`92c8d99`](https://github.com/Levix0501/hoot/commit/92c8d998781a5ab4231393896600fee8e1f2e29f) - The settings have a Skills page that shows the skills your agents have, for every project and in each, where you install more from a GitHub link as with `npx skills add`, picking the skills, their scope and the agents that get them, and where you update or remove them.

- [`7ec7812`](https://github.com/Levix0501/hoot/commit/7ec78126c420a5f872363ef484003b967cf4002e) - Every task on the Tasks page opens in a panel of the same size, as large as the page, instead of one over its row that was smaller the lower the row was and the less the task had to show.

### Patch Changes

- [`81a4fbd`](https://github.com/Levix0501/hoot/commit/81a4fbdf5a477e9b0f95cbffedd95a1967b9ee69) - A task that starts by itself, or that you start on the Tasks page, no longer switches the sidebar to its project.

- [`80fd054`](https://github.com/Levix0501/hoot/commit/80fd054e460bf20eb4657d5d7838749005e2cdd7) - Markdown files outside your projects no longer open in windows of their own: opened from Finder, dropped on Hoot or ⌘-clicked in a session (Ctrl-clicked on Windows), they open in a tab beside what you are viewing, and files and localhost pages ⌘-clicked in a chat open beside that chat.

- [`055fa90`](https://github.com/Levix0501/hoot/commit/055fa908ca4ef09a83e1068bddb45c3c131a7c30) - Notes on a page's elements are sent to the agent as text alone, without pictures, and say exactly which element each is on, also among many alike, such as the buttons of a list.

- [`b9d89e8`](https://github.com/Levix0501/hoot/commit/b9d89e882feefa4f74ddd858186c47083558d7f5) - The sidebar and the Tasks page no longer show Merge and Review for a task whose agent stopped without changing anything.

- [`efb5d9f`](https://github.com/Levix0501/hoot/commit/efb5d9f67766ed2cfa7bae1e62a66d589aa25359) - ⌘D keeps splitting after the session beside a new split closes before anything was opened in that split.

- [`b64d399`](https://github.com/Levix0501/hoot/commit/b64d399756c8ff3d9e5c9ac172ea2946a7b05fb8) - The Tasks page's list shows each task's priority until the task is done, with icons that tell low, medium and high apart at a glance.

## 0.1.0

### Minor Changes

- [`7c66c19`](https://github.com/Levix0501/hoot/commit/7c66c19653749dcb32f70879c3517d66d8af19dc) - The first stable version of Hoot, the all-in-one AI workbench: plan the work, run coding agents, see what they build and merge it, all in one window.

### Patch Changes

- [`c9d2b57`](https://github.com/Levix0501/hoot/commit/c9d2b57c035d1d93519c1dd504af6ab5bba3d6e0) - A failed update, install, version switch or uninstall no longer stays on the Agents page once Hoot finds it done outside Hoot, such as in a terminal, or once you pick another version.

- [`3bb3d2f`](https://github.com/Levix0501/hoot/commit/3bb3d2fa7e73ff94db6f1e55ecdf9d226acfd28f) - Opening a task on the Tasks page no longer moves its title: the title and the project's badge before it stay where the list has them.

## 0.1.0-alpha.72

### Minor Changes

- [`ddad3c9`](https://github.com/Levix0501/hoot/commit/ddad3c943c8f86a1e6566850c02b4b69cf414c6b) - Right-clicking a file's tab opens a menu that reveals the file in Finder, or File Explorer on Windows, copies its path or closes it.

- [`1e7723e`](https://github.com/Levix0501/hoot/commit/1e7723ee6709caf7938f1a3fb6cea5dacdd27762) - The settings have a Prompts & Skills page to edit what Hoot tells agents to write issues and merge worktrees, to edit or uninstall the skill it gives them, and to go back to Hoot's own with Restore default.

- [`634032d`](https://github.com/Levix0501/hoot/commit/634032dfdf7ca0fce38c0fcb3a16d2950fcd9cfa) - The + after a folder's tabs opens a panel with a field that takes a web address, a file's path or a few letters of a file's name, over the agents, Terminal, the browser, the localhost pages its sessions run and the files changed last.

- [`9725187`](https://github.com/Levix0501/hoot/commit/97251872f1f87ded45162edb21d6a9981a2b13ba) - A worktree being deleted says so in the sidebar and on the Tasks page until it is gone, and nothing else can be done with it meanwhile.

### Patch Changes

- [`8d141cf`](https://github.com/Levix0501/hoot/commit/8d141cf7345904f73bd177226e6b21de3df3fc20) - The button for writing notes on a page in a browser tab has a mouse pointer in a square for its icon, instead of the speech bubble that New chat has.

- [`6b88aa8`](https://github.com/Levix0501/hoot/commit/6b88aa8b800a967337b0baf89608394ffc749aa7) - After a menu or a dialog took away what it was opened on, such as the last session's tab or a routine, the keyboard focus no longer lands on an unrelated button, often an invisible one, which Space would then press.

- [`62480f6`](https://github.com/Levix0501/hoot/commit/62480f662bd412d31d434cb6b21ec9c73571ae8e) - Markdown files and localhost links ⌘-clicked in a session (Ctrl-clicked on Windows) no longer switch to another session: they open beside the one you clicked in, also from another project or worktree, and a chat's files open in a window of their own.

- [`9781c72`](https://github.com/Levix0501/hoot/commit/9781c7234e07ca5a44db14beda5313bf6c90989c) - On macOS, open OpenCode sessions no longer miss a change to your providers made just as another OpenCode session starts.

## 0.1.0-alpha.71

### Minor Changes

- [`60f5f30`](https://github.com/Levix0501/hoot/commit/60f5f3009252d4ea34d7b5c5ada09eafb65005a6) - Agents can open a localhost page in a browser tab beside their session without switching to it, take screenshots of it, read its console errors and reload it, with `hoot browser` commands that Hoot tells them of.

- [`bcc3e70`](https://github.com/Levix0501/hoot/commit/bcc3e709ac0db0355d2eb10b897b7a3857c4989e) - Merge no longer deletes the worktree: once its agent has merged it, its issue is done, and the worktree stays, with its branches and sessions, until you delete it.

- [`9e1dd69`](https://github.com/Levix0501/hoot/commit/9e1dd69b40006c765ac86dfef0449bfbe60e230b) - The sidebar shows each light left of its agent's icon and how long ago at the row's end, sets worktrees apart, no longer has Needs you, and puts Merge and Review under the branch of a worktree whose agent stopped, Review opening its changes over any page.

- [`28cbcb2`](https://github.com/Levix0501/hoot/commit/28cbcb24e495dc6c733368ece595e614f2a0c08a) - The Tasks page lists each task on one line that says how long it has been where it is, with Start, or Merge and a Review that counts the lines added and removed, under its title.

## 0.1.0-alpha.70

### Minor Changes

- [`37085b5`](https://github.com/Levix0501/hoot/commit/37085b5d41302299a20f7838a19426e66516bab4) - Localhost links ⌘-clicked in a terminal (Ctrl-clicked on Windows) open in a browser tab beside their session, and notes written on the page's elements can be sent to an agent working in the same folder, with a picture of each element.

## 0.1.0-alpha.69

### Minor Changes

- [`790b7a1`](https://github.com/Levix0501/hoot/commit/790b7a1fba0624d7e96c77f459d8826eac0c86cb) - Agent pickers now title each agent with the model it runs and its effort level: menus show a monospace model column with the effort level after it, buttons and chips show `model · effort` (falling back to the agent's name where the model is not known), and agent menus no longer draw separator lines or mark the default agent.

- [`581956a`](https://github.com/Levix0501/hoot/commit/581956a0c2be4b4bfb95a331dc213958397c2845) - Delete in the sidebar and Discard on the Tasks page now delete the worktree and its branches at once instead of starting an agent, asking first only when changes not merged into the project folder's branch would be lost.

- [`b472ede`](https://github.com/Levix0501/hoot/commit/b472ede8bba3bbc7f0f1804922b9e08d25229636) - Merge now asks the agent that worked in the worktree to merge it, in its own session, and Hoot deletes the worktree and its branches once everything in it is merged, or at once when nothing is left to merge.

### Patch Changes

- [`e44e0e2`](https://github.com/Levix0501/hoot/commit/e44e0e2d287dcc6dd70d38d73d0163ed0ac8fcc3) - The agent that writes your issues now writes the description first, with all you asked for, and then a title that sums it up.

- [`9e7283d`](https://github.com/Levix0501/hoot/commit/9e7283d017f4dbccd6310e2a422ec6b4b138c0a0) - Choosing a project in the column of projects now also brings up the tab you last looked at in it, such as its session, while any are open there.

- [`fa440f8`](https://github.com/Levix0501/hoot/commit/fa440f86a39a5961f8d8f3a37ba78079eff33f45) - A Claude Code session whose turn ends while commands it started run on in the background shows as done instead of spinning.

## 0.1.0-alpha.68

### Minor Changes

- [`0f1da48`](https://github.com/Levix0501/hoot/commit/0f1da487cbfd713373f2045b23482ef9f9f83121) - The sidebar no longer has New issue, an Issues button or a list of issues: issues are written and seen on the Tasks page, and the issue pages, the New issue dialog, issue tabs in panes and dropping an issue on a session are gone.

- [`955d42b`](https://github.com/Levix0501/hoot/commit/955d42b1d3232dede4871a0b688ad77e76b2313c) - The Tasks page can start queued tasks by itself, from the button at the top of its task list: it keeps up to the number you pick, 1 to 5, under way, counting every task started until it is merged or discarded, and starts the queue's first task whenever there are fewer.

### Patch Changes

- [`f678859`](https://github.com/Levix0501/hoot/commit/f678859f485a5218922dca360f9730850e8cec0b) - Issues no longer have a Backlog status: issues in it become To Do, new issues start as To Do, and the Backlog view, icon and CLI name are gone.

- [`86c31e6`](https://github.com/Levix0501/hoot/commit/86c31e66e2dd67a367307ebc83fc110bba21c0d5) - The agent that writes your issues sets each one's priority, from how urgent you say it is or, when you don't say, from what the issue is, instead of leaving it at no priority.

- [`bf8ed11`](https://github.com/Levix0501/hoot/commit/bf8ed11e7e1a09ba18436150f3535d0b10dd9e9a) - `Merge into <branch> & Delete ▸` in a worktree's menus becomes `Merge ▸`, as on the Tasks page, with `Merge into <branch> & Delete` above its agents.

- [`8293781`](https://github.com/Levix0501/hoot/commit/829378162a65a9e76db1fc3f47e987b58d1d0796) - Merging a task from the Tasks page keeps the page as it is while the merge agent runs, instead of showing its session.

- [`5e3627c`](https://github.com/Levix0501/hoot/commit/5e3627cf1a3e2c7a241d014e1827b4b183753c29) - An agent started on a task, a merge or a routine shows a spinner until it begins working, instead of flashing a green light, and Merge and Review on the Tasks page, while it starts.

## 0.1.0-alpha.67

### Patch Changes

- [`0091c67`](https://github.com/Levix0501/hoot/commit/0091c671fe93f7bb3dde2878dcf72e2ed8583eae) - An issue in progress goes back to To Do once its worktree is deleted without being merged, instead of staying In Progress with no one working on it.

- [`9368da7`](https://github.com/Levix0501/hoot/commit/9368da78f58c2a24c13a0c5f8840b4688be746ee) - Tasks whose agent has stopped show Merge and Review on their card, and Review, also in a task's context menu, shows what merging its worktree would bring in, file by file, beside a tree of the changed files.

- [`0778853`](https://github.com/Levix0501/hoot/commit/077885368eb85f83095edc9ec3c0e775da9610ec) - A started task's context menu on the Tasks page holds what can be done with the task, Review, Merge and Discard, instead of its worktree's menu, which stays in the sidebar.

- [`76d49d3`](https://github.com/Levix0501/hoot/commit/76d49d32a613b32f746ab927d2756cdff9ebd87e) - A press on the window's top row closes an open dialog, side panel or Tasks issue panel, as a press anywhere else around it does, instead of moving the window.

- [`2c20d2d`](https://github.com/Levix0501/hoot/commit/2c20d2de05c7ece50be6d342f44b7b72872cd361) - The update button is one of the buttons at the foot of the column of projects, a blue circle whose edge fills as the update downloads, instead of a pill that widened over the sidebar.

## 0.1.0-alpha.66

### Minor Changes

- [`09a72e2`](https://github.com/Levix0501/hoot/commit/09a72e28490bd275370224f57c34d19b23e4225e) - The Tasks page's queue is now kept by Hoot rather than by its window, so a phone paired with the computer shows the same queue, adds issues to it, starts them, and talks to the agent that writes issues.

### Patch Changes

- [`7924140`](https://github.com/Levix0501/hoot/commit/7924140200d69bf80b5d0e6e9ae0f7dec4c827c2) - A worktree made for an issue now goes by the issue's title wherever Hoot names it, following the title as it changes, and a worktree's name too long for its row scrolls while the pointer is on it.

- [`5215ab8`](https://github.com/Levix0501/hoot/commit/5215ab890f081865cb55702fdec457ef3f055b7e) - The agent that writes your issues no longer repeats the title in the description: a request the title says in full becomes an issue with an empty description.

- [`7bd15ae`](https://github.com/Levix0501/hoot/commit/7bd15ae0523c3c8ae8ecbff349918eb736bcefd1) - A Codex, Pi or Antigravity CLI agent can now write your issues in the Tasks chat, on the computer and from the phone, on the provider and model its sessions use.

- [`aa40485`](https://github.com/Levix0501/hoot/commit/aa4048564e1335ab64dbc3950104c2aea29b9695) - Pi sessions on your own providers now send pictures to the models that take them.

- [`36af094`](https://github.com/Levix0501/hoot/commit/36af0941c98e97dc13c75014704c8e8cb5c353c7) - A worktree with a single session no longer expands in the sidebar: its row shows the session's agent and light, and a click opens the session.

## 0.1.0-alpha.65

### Minor Changes

- [`f41916a`](https://github.com/Levix0501/hoot/commit/f41916aedc4df4e11e036f716c7abddddd419711) - The sidebar now gives every open session a row of its own under its project or worktree, which a click opens, with each place's closed sessions behind a "closed" row that lists them; project and worktree rows show their branch on a second line and only expand and collapse, a collapsed one showing the agents inside it and their light, and the card that listed a folder's sessions is gone.

- [`f41916a`](https://github.com/Levix0501/hoot/commit/f41916aedc4df4e11e036f716c7abddddd419711) - The sidebar now has a column of projects at its left, beside rows as wide as before: each project is a colored badge with the light of its sessions, a click shows that project alone beside the column, and Chats, Issues and Settings sit at its foot in place of the tabs.

## 0.1.0-alpha.64

### Minor Changes

- [`c45eb37`](https://github.com/Levix0501/hoot/commit/c45eb37a2acc3d74b63598f25521f837900b3f4a) - On the Tasks page, a click on an issue in the work list opens it over the page, editable, beside its agent's live terminal, which starts, resumes or continues there, and grows into the session's page at the click of a button.

### Patch Changes

- [`e8478d6`](https://github.com/Levix0501/hoot/commit/e8478d6bad7e6f014c70e58636ef066d860e0d16) - In the New issue and routine dialogs, the handles beside each block of the text show as soon as the pointer is over it, rather than only after a click in the text, and no longer vanish as the pointer moves over to them.

- [`8ba9a16`](https://github.com/Levix0501/hoot/commit/8ba9a16552eeaec9a1dc7066896d6df948d9b493) - On the Tasks page, the descriptions of issue cards, written by hand or by the agent, work as the New issue dialog's does, with the same placeholder and a handle beside each block that drags it elsewhere.

- [`018b182`](https://github.com/Levix0501/hoot/commit/018b1826e73b582dd2cf6a79d54782d2cd079427) - The Tasks page's chat and work list now always split its width evenly, whatever the window's size.

## 0.1.0-alpha.63

### Minor Changes

- [`676d779`](https://github.com/Levix0501/hoot/commit/676d7790c8f2f70082caf5aae9231174dd2e7dc9) - The agent that writes your issues also names the branch for the work, such as `fix/coupon-field-width`, and starting an issue makes its worktree on that branch instead of one named after the issue's number; `hoot issue create` takes one with `--branch`.

- [`4288489`](https://github.com/Levix0501/hoot/commit/4288489b8f42457c45c178030efad26a0b332cee) - Hoot opens Markdown files from Finder's Open With, dropped on its window or ⌘-clicked in a terminal: one in a project opens in a tab beside its sessions, any other in a window of its own.

### Patch Changes

- [`7ba8659`](https://github.com/Levix0501/hoot/commit/7ba8659790f9054c552cc9ac90444dde72feb884) - A Claude Code agent can now write your issues in the All work chat, on its own provider, model and effort level, without your Claude Code settings, hooks, plugins or instructions.

- [`22f27ca`](https://github.com/Levix0501/hoot/commit/22f27ca32ba14a9abebea3185bca7e633ae64986) - Clicking in an issue's description that ends with a list, a picture or a video no longer adds an empty line under it.

- [`6b0d54f`](https://github.com/Levix0501/hoot/commit/6b0d54f2af07033e397c6f2e61b7666e0b2b7b50) - Pictures and videos you attach while an issue is written with an agent show in its card's description, like in an article, instead of as small tiles beside it.

- [`fafd4ac`](https://github.com/Levix0501/hoot/commit/fafd4acdb3df77926f50204f3f3a0ad7594a613e) - Files you drop or pick into an issue or while one is written with an agent are no longer copied: the issue shows them and points agents to them where they are, and only pasted pictures are kept by Hoot.

- [`1851b0e`](https://github.com/Levix0501/hoot/commit/1851b0e9e12aa7e31b626bf79307b81b5f0b6617) - The agent that writes your issues puts what you say and attach more clearly, keeping its meaning, and no longer adds details, reasons or a list of what has to be true when it is done that you did not ask for.

- [`b9fca6a`](https://github.com/Levix0501/hoot/commit/b9fca6a73334e81a10e4653572a9d141e83942b5) - On the Tasks page, an issue written by hand is now a card above the agent's box instead of a separate mode, and whichever of the two is in use shows in full while the other folds to its first line.

- [`be58f8e`](https://github.com/Levix0501/hoot/commit/be58f8ef128217bbc7e9f7f4fc12b2665ff76d94) - All work is now called Tasks, and its chat's box stays at the bottom of the page, also before anything is said.

## 0.1.0-alpha.62

### Minor Changes

- [`6e89251`](https://github.com/Levix0501/hoot/commit/6e89251de2ef87acee0c22b9d83ba54cf23c9aca) - All work, above New chat in the sidebar, opens a chat where an OpenCode agent you set up turns what needs doing into an issue to edit and confirm, or a page where you write the issue yourself, pictures and videos included.

- [`d3be085`](https://github.com/Levix0501/hoot/commit/d3be085436877354b83070fb466a3f2ddff5f125) - The All work chat takes folders as well as files, dropped on it or picked with the paperclip, and its agent reads what is attached as it writes the issue.

- [`6f7a9fd`](https://github.com/Levix0501/hoot/commit/6f7a9fdacd3ec06e287236f4735076971bc5ede8) - The All work chat's agent writes each issue from what you say and attach, without reading your projects' code, and takes its project from what you say or the one picked above the box, asking which one when it cannot tell or the two disagree.

- [`44ecee5`](https://github.com/Levix0501/hoot/commit/44ecee54abf5cccb7d2b825d1f30338e643ea16a) - Issues written on the All work page go into a queue for the agent you pick, and the list beside the chat shows the work handed to agents: what needs you first, then what they are working on, then the queue, each started with a click, then what is done.

- [`3da2c01`](https://github.com/Levix0501/hoot/commit/3da2c013b0009afa251f80342804ceaba47ebfae) - Issue descriptions take pictures and videos pasted, dropped or picked from the `/` menu, and an agent given an issue gets copies of them in `.hoot/tmp/media` of its folder, with their paths in the issue's text.

- [`c964db0`](https://github.com/Levix0501/hoot/commit/c964db0c036cd822ec72adaa1f7a1931d8be92ad) - Issues no longer have labels, sub-issues, blocking issues or an activity list: what issues had of them is deleted, along with the Labels settings page and the `hoot` commands for them.

### Patch Changes

- [`c811092`](https://github.com/Levix0501/hoot/commit/c8110924a5ebe8e6fc2b80c926a1ee606c3c11e5) - What is attached in the All work chat's box lines up in a row that scrolls sideways, files as tiles with a preview of what they hold and folders as cards, and the page turns blue while files are dragged over it.

- [`b2a0ded`](https://github.com/Levix0501/hoot/commit/b2a0dedb650ba136a3a0c524d1b5d2bd9b648f40) - The New issue dialog has a Create & Send button: pick an agent from it to create the issue and send it to that agent, as an issue's send button does.

- [`e5f2686`](https://github.com/Levix0501/hoot/commit/e5f26868c2658349af0f8acb7e006d9158b73cbe) - Panes that are not focused are no longer dimmed.

## 0.1.0-alpha.61

### Minor Changes

- [`ad1e486`](https://github.com/Levix0501/hoot/commit/ad1e4866c642a561585593055010977c15cfc205) - `Merge into <branch> ▸` in a worktree's menus becomes `Merge into <branch> & Delete ▸`, whose agent then deletes the worktree and its branch too; it and `Delete ▸` close the worktree's sessions as they start and delete their own session once neither the worktree nor its branch is left and the agent has finished, and a merge makes the worktree's issue Done once the worktree is gone.

### Patch Changes

- [`e00a0c0`](https://github.com/Levix0501/hoot/commit/e00a0c000289f20aacebde19e622b6c32b000178) - New chat in the sidebar has a speech bubble with a plus for its icon, which no longer looks like New issue's.

- [`3563afe`](https://github.com/Levix0501/hoot/commit/3563afe401ca4d03495621f6f6a6f64ff37e365c) - The sessions in a folder's card stand apart from one another, and pointing at one shows buttons that close or archive it.

- [`0e4a4f7`](https://github.com/Levix0501/hoot/commit/0e4a4f7b5686312259af2253c98e250282975aad) - The card beside a folder's row opens a little sooner and without fading, and moving on to another folder's row keeps it in view until that row's card takes its place.

- [`afb0041`](https://github.com/Levix0501/hoot/commit/afb0041f9dc5ea5738e1f2188059353ef2c84487) - Names and titles cut off on the rows of the sidebar's Chats and Issues tabs now scroll to their end while you point at them.

## 0.1.0-alpha.60

### Minor Changes

- [`937116e`](https://github.com/Levix0501/hoot/commit/937116ea349fd650fb5cd4cd8046e0166991772b) - Pairing now shows a QR code that the phone app scans instead of typing the address and the code, and the phone keeps every address the computer has, so that it finds the computer on any network the two share, as one that Tailscale makes.

### Patch Changes

- [`3007ad2`](https://github.com/Levix0501/hoot/commit/3007ad2119f925a0555f3f74ee0f8230196c3dc9) - Add Project in the Projects tab looks like New chat, New issue and All issues.

- [`9c40459`](https://github.com/Levix0501/hoot/commit/9c40459bd00f89d15260ed54c90efe68b83f5373) - The Projects, Chats and Issues tabs keep showing their session light and open issue count while chosen.

## 0.1.0-alpha.59

### Minor Changes

- [`b70961c`](https://github.com/Levix0501/hoot/commit/b70961c3c08591c40087e1011bf61598a69a2d82) - The sidebar now starts with New chat, whose click opens the agents to pick from, New issue and Routines, keeps Needs you above Settings so that the tabs no longer move, puts Add Project at the top of Projects, and in place of the grey tabs shows all of a folder's sessions, open or closed, in a card beside its row while you point at it; names that are cut off there, on the rows and on tabs scroll while you point at them.

### Patch Changes

- [`3ea44bf`](https://github.com/Levix0501/hoot/commit/3ea44bfa8d403d71f54a8d866e8aad646caf73e2) - Needs you no longer lists the session you are looking at.

- [`785ed7a`](https://github.com/Levix0501/hoot/commit/785ed7a6f88eb955c1a3225d8ad68afd486b1ef9) - Terminals use a newer xterm.js, which no longer shows output twice when a terminal is resized while a lot of output arrives, nor leaves terminals blank after the GPU restarts.

## 0.1.0-alpha.58

### Minor Changes

- [`d444b53`](https://github.com/Levix0501/hoot/commit/d444b5351c7aaf4743ee818e062eaeb80b08a93b) - The sidebar now lists the sessions that need you at its top, above Projects, Chats and Issues tabs, shows a project's own folder on the project's row and each worktree on a single row with its branch and its sessions, and keeps closed sessions as grey tabs after the open ones.

### Patch Changes

- [`d571398`](https://github.com/Levix0501/hoot/commit/d5713984fb3142e98850d10fe3a9841f2e4badd0) - A Claude Code agent on a model that models.dev does not list anywhere now offers all of Claude Code's effort levels, rather than none.

- [`d571398`](https://github.com/Levix0501/hoot/commit/d5713984fb3142e98850d10fe3a9841f2e4badd0) - An agent on a model added to a provider by hand before models.dev lists it there, such as DeepSeek V4.1 Flash 1214 on Bailian Plan, now offers the effort levels and keeps to the token limits that most other providers list for that model.

## 0.1.0-alpha.57

### Patch Changes

- [`0a2b42e`](https://github.com/Levix0501/hoot/commit/0a2b42ed07e351c01590e676df4ffab6f8b9ef70) - A Terminal session's light no longer keeps what a program in it reported once that program ends, after Hoot restarted or when another computer shows the session.

## 0.1.0-alpha.56

### Patch Changes

- [`1960fcc`](https://github.com/Levix0501/hoot/commit/1960fcc8a7af99ebbd7faeecb4b402ee76e20a5a) - In a narrow window, the issue list no longer scrolls sideways when an issue's title is long, which pushed the project, date and button at the end of each row out of sight; long titles are cut short instead.

- [`dc23621`](https://github.com/Levix0501/hoot/commit/dc2362139e50f198389dd6f783cf5df59c423d38) - A session on another computer no longer opens by itself when Hoot starts or when the last session of a row closes, which resized its terminal there to fit this window too; it stays in the sidebar until opened.

## 0.1.0-alpha.55

### Patch Changes

- [`a906f51`](https://github.com/Levix0501/hoot/commit/a906f5163133914e96d2b1973b4b9cda75d06dbe) - Settings › Computers no longer lists the address a proxy in TUN mode takes, such as `198.18.0.1`, among the addresses other computers can connect to.

- [`c808441`](https://github.com/Levix0501/hoot/commit/c808441e53f925b72a727484061d3a53996c9977) - A session on another computer no longer gets stray text such as `[?1;2c` typed into it, which came from both computers' Hoots answering its programs' questions to the terminal.

## 0.1.0-alpha.54

### Minor Changes

- [`c1d33a0`](https://github.com/Levix0501/hoot/commit/c1d33a069aae277c39a4e91938272209b2ac7d8b) - Another computer's chats and routines show among this computer's, marked with that computer's name, and can be started, run, edited, archived, unarchived and deleted from here, staying on that computer.

- [`cb58872`](https://github.com/Levix0501/hoot/commit/cb588725a8bfe4880fb349a2980927bd149e1a17) - A new Computers page in the settings pairs Hoot with Hoot on another computer on the local network, by that computer's address and a code it shows, after which that computer's projects show in the sidebar.

- [`f8b1d1d`](https://github.com/Levix0501/hoot/commit/f8b1d1da318723130cf20910db74af15744a515d) - Files in another computer's projects can be browsed, opened, edited, created, renamed and deleted from this computer's file panel, which follows the changes made to them there.

- [`2b57832`](https://github.com/Levix0501/hoot/commit/2b5783232d7ce5206ba70c0d22c39274c420d553) - Another computer's issues show among this computer's in the Issues page and the sidebar, marked with that computer's name, and can be created, changed, labelled with its labels, sent to its agents and deleted from here.

- [`1b1cfb9`](https://github.com/Levix0501/hoot/commit/1b1cfb95755390eeac9f5db23670c6a80bae0097) - A session on another computer greys out and takes no typing while that computer is offline, and opens its links to `localhost` at that computer's address; when the two computers' Hoots can't connect, Hoot says which one to update.

- [`2ba6c4d`](https://github.com/Levix0501/hoot/commit/2ba6c4dcc97bff8f4744a55af0c2d70bedf19171) - Sessions in another computer's projects can be started, used and closed from this computer's window, live alongside that computer's own window, each terminal at the size of the smallest window showing it.

- [`535a299`](https://github.com/Levix0501/hoot/commit/535a2991dc231c5ad414ab970a702d2f0e57c4b8) - Worktrees of another computer's projects can be created, merged, deleted and removed from this computer's sidebar, with that computer's agents, and their paths copied as that computer has them.

### Patch Changes

- [`d53d296`](https://github.com/Levix0501/hoot/commit/d53d29642e28aff852828cc59387650ca9d1adda) - Typing right after a file opens with its editor focused, as after a double click in the file tree or New File, goes into the file instead of being dropped until a click or an arrow key.

- [`222dd7b`](https://github.com/Levix0501/hoot/commit/222dd7b24a5f66ac4a6891f90a87108a4ef6b225) - On macOS, Return renames the file or folder focused in the file tree, as in Finder, and ⌘↓ opens the focused file, which Return used to do.

## 0.1.0-alpha.53

### Minor Changes

- [`c3f6e2a`](https://github.com/Levix0501/hoot/commit/c3f6e2a197139b90975b09debb91141a6c2e9a83) - The file tree's context menu now creates files and folders, renames an entry (also F2) with its open tabs following it, and moves entries to the Trash (also ⌘⌫, or Delete on Windows) after asking.

### Patch Changes

- [`52d15b4`](https://github.com/Levix0501/hoot/commit/52d15b4eb3a5fcaed1951f6b3327790607ad042f) - Worktrees created when sending an issue to an agent are now named `issue-<number>` instead of including the issue's title.

- [`395c047`](https://github.com/Levix0501/hoot/commit/395c047485d26375547ee48c2f9a8acfe38614a0) - The trackpad and mouse wheel now scroll Claude Code's fullscreen interface, OpenCode and other programs that take the wheel about as far as they scroll a terminal's own history, instead of about a third as far.

## 0.1.0-alpha.52

### Minor Changes

- [`97f2153`](https://github.com/Levix0501/hoot/commit/97f21534a43749abec687cf358406cc37e8f1aff) - While a worktree shows, chats, issues and files opened from the sidebar or the file tree now open beside the focused pane, in the pane to its right or in one split off there, and a chat or an issue opened again from another worktree moves there.

### Patch Changes

- [`9d605e2`](https://github.com/Levix0501/hoot/commit/9d605e2a29491a19b432b0cb861af0b4184ec5d3) - After Hoot restarts, as for an update, a session's light shows what its agent was doing instead of turning idle: one at work still shows it working, and one that finished unseen still shows it done.

- [`23d1885`](https://github.com/Levix0501/hoot/commit/23d1885cec26e0cd92399cf1026970b5256367a5) - Links in the terminal, web addresses in plain text included, open in the default browser with ⌘-click on macOS and Ctrl-click on Windows, where a click on one used to ask whether to open it and then open nothing.

## 0.1.0-alpha.51

### Patch Changes

- [`635b8dc`](https://github.com/Levix0501/hoot/commit/635b8dccae8e0fa0182ca68577ba3f1b0aa6f80c) - The collapsed Issues group's title sits centered between the lines around it, and the info bar under a Claude Code session is as high as the sidebar's Settings row and lines up with it, in slightly larger text.

## 0.1.0-alpha.50

### Patch Changes

- [`1cc15d1`](https://github.com/Levix0501/hoot/commit/1cc15d1ecd730aca39ee3d22ed40c9e65aba3263) - On macOS, sessions start again: since sessions began running in the background, every one failed with "Could not start the session: [object Object]", and a session that cannot start now says why.

## 0.1.0-alpha.49

### Minor Changes

- [`3502289`](https://github.com/Levix0501/hoot/commit/350228971b773ab48415b1e5f3994d2f6435f79b) - Sessions keep running in the background when you quit Hoot or it restarts to update, and show again with their output when Hoot opens. The first time you quit with sessions running, Hoot tells you so; to end them, stop them in Settings › About, or choose Hoot › End All Sessions and Quit on macOS.

## 0.1.0-alpha.48

### Minor Changes

- [`e8b4b2d`](https://github.com/Levix0501/hoot/commit/e8b4b2da400edc11bb04f805eb491a909066a4a9) - The Issues window is now a group at the bottom of the sidebar that lists the open issues by status, opens the new issue dialog from its title or from a status, and grows or shrinks by dragging its top edge, while issues still drag onto another status or onto a running agent's terminal.

## 0.1.0-alpha.47

### Minor Changes

- [`e2cfe9f`](https://github.com/Levix0501/hoot/commit/e2cfe9f07f4d5e724582e726a5c2d865a771bc6e) - Files clicked in the tree open in tabs of their own among the sessions of their worktree, and the tabs split into panes side by side or one above the other, by dragging a tab onto a pane or with Ghostty's keys (⌘D, ⌘⇧D, ⌘⌥ and ⌘⌃ with an arrow, ⌘⌃=, ⌘⇧↩), with the lines between panes dragged to resize them.

## 0.1.0-alpha.46

### Minor Changes

- [`b30985b`](https://github.com/Levix0501/hoot/commit/b30985b97386b778fba262a75ba044cc752c4af7) - The bar under each Claude Code session now shows only its model and effort level, the level an agent picks from the moment the session starts, and its context and the computer's memory in use as rings with their tokens and gigabytes beside them and a tooltip naming each.

### Patch Changes

- [`e210ca5`](https://github.com/Levix0501/hoot/commit/e210ca56e2bd04e0d0a8db54e4f31b5b52e6c5ff) - Pi joins the agents: Hoot installs, updates and uninstalls it, runs it on the providers it is signed in to or on yours, and keeps its chats in their conversations.

## 0.1.0-alpha.45

### Minor Changes

- [`5f13779`](https://github.com/Levix0501/hoot/commit/5f1377936533813d0a41a0bb248fcf540dd8edc4) - A bar under each Claude Code session now shows its model and effort level, how full its context window is, the memory it holds and the tool it runs or how far its todo list is, in place of the memory readout beside Settings.

## 0.1.0-alpha.44

### Patch Changes

- [`27731df`](https://github.com/Levix0501/hoot/commit/27731df3a67b44f06c333dab8006cf57376db184) - The memory readout beside Settings and its list no longer shift sideways as the list opens and closes or as the total changes, and a total from 1000 MB on shows in GB.

## 0.1.0-alpha.43

### Patch Changes

- [`4fe57b3`](https://github.com/Levix0501/hoot/commit/4fe57b32c968acf111487c458410bef37fcd0833) - Fixed the sidebar resource usage readout on Windows so each session reports its own processor and memory use instead of matching System Idle Process, excludes the background PowerShell reader from Hoot's own usage, and reports private working set memory matching Task Manager.

## 0.1.0-alpha.42

### Minor Changes

- [`a95beff`](https://github.com/Levix0501/hoot/commit/a95beff6c37c3caf2a4923d7e9f82e33626b7701) - Beside Settings, Hoot now shows how much memory it and its sessions hold, and clicking it lists what each running session uses of the processor and memory, by project, with Hoot's own use and the computer's memory below.

### Patch Changes

- [`b76fc74`](https://github.com/Levix0501/hoot/commit/b76fc74c3673a6e37b9d2614f7dad643d2acc28d) - Agents that follow Latest, or Claude Code's Stable, now update on their own: shortly after Hoot starts and every hour after, Hoot updates any that is out of date as Update would, instead of leaving it to the agent's own updater, and sessions already running keep the version they started with.

## 0.1.0-alpha.41

### Patch Changes

- [`387e472`](https://github.com/Levix0501/hoot/commit/387e472ca90477ba478755209310c5676f956b14) - Switching sessions while a mouse button is still held in a terminal no longer types text like `aN;NaNM` into the agent there, and clicks in a terminal, such as on Claude Code's Jump to bottom, no longer stop working for good after a mouse release goes missing.

## 0.1.0-alpha.40

### Patch Changes

- [`48cc99d`](https://github.com/Levix0501/hoot/commit/48cc99d648dd1d6c335099bafa0eff262cc6b440) - Use Ctrl+Enter (with Alt or Shift variants) and show platform-appropriate modifier key labels when creating or editing issues, routines, and sub-issues on Windows and Linux.

- [`53fae34`](https://github.com/Levix0501/hoot/commit/53fae3484734b33fab9babb2a35d2c66f9f61079) - Redesigned the Routines search and filter bar into a unified card-width command bar with `/` shortcut focus, searchable scope selection, inline agent filtering, and one-click clear.

- [`39bb75e`](https://github.com/Levix0501/hoot/commit/39bb75eaf9d2582a809d05a63396a30036473da2) - The New routine and Edit routine dialogs now use the same rich-text Markdown editor and composer layout as New issue, routine card previews render line breaks without raw `<br>` tags, card focus rings are no longer clipped at the top of the Routines deck, and title inputs no longer show a spurious scrollbar on Windows.

## 0.1.0-alpha.39

### Minor Changes

- [`3d3a9a6`](https://github.com/Levix0501/hoot/commit/3d3a9a6d50afbfc594706c2ccabeef903a7a31bf) - Added a Routines page where you can save repeatable agent instructions—scoped to a project (running in its local folder or a fresh worktree) or global (running as a chat)—with a preferred agent, project and agent filters, pinning, and one-click launch.

### Patch Changes

- [`e708716`](https://github.com/Levix0501/hoot/commit/e70871625a63e6a520191cc800d191859fc06767) - Tooltips throughout Hoot now share the top navigation bar's pill style, with a faint border, no arrow or animation, and shortcuts in a subtle tinted box.

## 0.1.0-alpha.38

### Patch Changes

- [`4c8df8f`](https://github.com/Levix0501/hoot/commit/4c8df8fe8a1168a13c76107beb406ae79d70724b) - Issues are now numbered #N instead of ISS-N, hoot's commands take an issue by its number, such as `hoot issue view 12`, and an issue dropped on an agent's terminal pastes its title as a heading above its description.

- [`bc37af0`](https://github.com/Levix0501/hoot/commit/bc37af096e753a2d671a151ec0b89b496d177dee) - Creating an issue no longer shows a success notification.

- [`174ad26`](https://github.com/Levix0501/hoot/commit/174ad260872f7e3ec81126a0343356e91181742d) - Harnesses on the Agents page can now be reordered by dragging, and the chosen order carries over to the Default agent picker, new session and chat menus, and the New worktree dialog without changing the default agent.

- [`ce7227f`](https://github.com/Levix0501/hoot/commit/ce7227fd17f2ede6bfc2ec991cb9220c67985ff4) - Open issues have a send button, on the Issues page, on the issue's page and in the Issues window, that picks an agent and starts it in a new worktree for the issue with the issue as its first message, moving the issue to In Progress.

## 0.1.0-alpha.37

### Patch Changes

- [`17665ca`](https://github.com/Levix0501/hoot/commit/17665cac27556225c9860733e5b7c0dd91c63fe8) - The panel of an agent on its own models says Not signed in where Antigravity CLI is signed in to no Google account, and reads the models again as it opens while none are offered, so they show once the agent is signed in.

- [`28eef78`](https://github.com/Levix0501/hoot/commit/28eef78fe77d5d67eb489cf0999125e27725284b) - Antigravity CLI's agent on its own models is called Google AI, after Google's AI plans, instead of Google account.

## 0.1.0-alpha.36

### Patch Changes

- [`c378803`](https://github.com/Levix0501/hoot/commit/c378803c77a431a44d769ca64295590bfe8c850e) - Claude subscription, ChatGPT subscription, OpenCode free models and Google account move from the Providers page to the Agents page: Hoot adds each as an agent, turned off, once Claude Code, Codex, OpenCode or Antigravity CLI is installed, and it can neither be deleted nor made a second time.

## 0.1.0-alpha.35

### Patch Changes

- [`9575b45`](https://github.com/Levix0501/hoot/commit/9575b45f6734458686ed0eb1077c05b870f66cff) - Antigravity CLI joins the agents: Hoot installs, updates and uninstalls it, offers the models of the Google account it is signed in with, and keeps its chats in their conversations.

- [`fbb1705`](https://github.com/Levix0501/hoot/commit/fbb1705b903e07c1ad9fc7b15864b43e4fce7abb) - Codex agents now work as Claude Code's do: Hoot no longer changes Codex's own configuration or makes agents of it, each session tells Codex its model's context and effort levels as models.dev lists them, without Codex's warnings about an unknown model or its background server, the ChatGPT subscription offers OpenAI's models even where Codex's configuration names another tool's catalog, a Custom provider offers OpenAI's models, and a model picked with `/model` stays when the chat is opened again.

- [`4027cb7`](https://github.com/Levix0501/hoot/commit/4027cb7560b0eab6a2719e6ba9f5d6dbaeafb503) - The Agents page installs agents with their official installers, offering npm when one fails, and each agent's version menu picks Latest, Claude Code's Stable, staying on a version or another version, and uninstalls any copy found on the computer.

- [`09c9005`](https://github.com/Levix0501/hoot/commit/09c900500cefd86f7ca83e692bce0050057b2c11) - Hoot now needs Claude Code 2.1.295, Codex 0.163.0, OpenCode 2.1.0 and Antigravity CLI 1.4.0 or later, the first versions that report their status: older ones start no sessions until they are updated on the Agents page, whose version menus offer no older versions.

- [`199c824`](https://github.com/Levix0501/hoot/commit/199c8243a25a5fef881d47620bc6e4bc75d3dddf) - OpenCode's free models are now only those OpenCode offers signed out, without the paid models it adds to them once signed in to the OpenCode Console.

- [`0908fae`](https://github.com/Levix0501/hoot/commit/0908fae26efb20bc8fd03991f7bfe76333d52c99) - OpenCode agents now work as Claude Code's and Codex's do: Hoot no longer makes agents of OpenCode's own configuration or writes providers into it, and takes out those it wrote, its OpenCode sessions run on a server of its own that takes the providers from a file of Hoot's, each model with its context, answer limit and effort levels as models.dev lists them and its key in the header its provider asks for, providers at a Responses address alone, such as OpenAI's API, run on OpenCode too, and a Custom provider without models offers Claude's or OpenAI's models by its address.

- [`0e9a11a`](https://github.com/Levix0501/hoot/commit/0e9a11a2a34cf817824a06e1a45f0611a978570f) - Session lights now follow the status agents report over OSC 7501: Codex, OpenCode 2.1 or later and Antigravity CLI sessions show when they are working, waiting for you or done, as Claude Code sessions do, and so do Terminal sessions running a program that reports its status.

## 0.1.0-alpha.34

### Patch Changes

- [`3bcaa29`](https://github.com/Levix0501/hoot/commit/3bcaa2926d46d739d259c0f1cf7c5a85e39f931f) - On Windows, the window's minimize, maximize and close buttons are now drawn by Hoot, and a side panel that opens over them, such as a provider's or an agent's, covers them instead of lying under them.

## 0.1.0-alpha.33

### Minor Changes

- [`ab8bfa1`](https://github.com/Levix0501/hoot/commit/ab8bfa13824ee7074758d2e3dd8a0b56bfbc651c) - Chats and saved sessions can be archived from the button on their row, which takes them out of the sidebar with a toast that can undo it, and the settings' Archive page brings them back or deletes them for good.

### Patch Changes

- [`f7a8352`](https://github.com/Levix0501/hoot/commit/f7a8352e03424fa31586d86f508920087548a3b8) - An agent's side panel no longer has Make default, which the agent's ⋯ menu and the Default agent picker on the Agents page still do.

- [`2d2eb58`](https://github.com/Levix0501/hoot/commit/2d2eb5849ad83c83177134cce1b19c750e21d5b4) - Clicking the name atop an agent's side panel now edits it instead of dragging the window, and the panel no longer draws a focus ring around itself.

- [`5fb4189`](https://github.com/Levix0501/hoot/commit/5fb41891f13c23d131885cf76e73400d1c81a632) - Closing or archiving a running session, or removing a missing worktree, takes its page away at once, while its agent ends in the background.

- [`ab8bfa1`](https://github.com/Levix0501/hoot/commit/ab8bfa13824ee7074758d2e3dd8a0b56bfbc651c) - Closing a running session no longer asks first, and the Confirm before closing switch is gone from the Agents page.

- [`da3450d`](https://github.com/Levix0501/hoot/commit/da3450d5e564759138a8117a9c834f3014a17871) - A Custom provider can now be added without models, and a Claude Code agent on one also offers Claude's models, on which Opus, Sonnet, Haiku, Fable and subagents run Claude Code's own models until mapped to others.

- [`c9d9d55`](https://github.com/Levix0501/hoot/commit/c9d9d550d0a3a4d76e81f6db074fd415198adffb) - Providers are now added and edited in a side panel like agents, which saves each change as it is made and shows a preset's addresses read-only, and an agent's own models, such as the Claude subscription, open there too.

- [`741411c`](https://github.com/Levix0501/hoot/commit/741411c9d97d0b76c0461880f0c6de3aa33cff89) - Notifications show centered at the top of the window as compact cards, tinted when something worked or failed, each with a close button.

## 0.1.0-alpha.32

### Patch Changes

- [`b1e6d83`](https://github.com/Levix0501/hoot/commit/b1e6d832170519adace4e35c9c97fefaf829007b) - Agents on the Agents page now open in a side panel that edits their provider, model, effort level, model mapping and arguments, always on a named model, with the effort level each model starts at marked Default.

- [`d564ab6`](https://github.com/Levix0501/hoot/commit/d564ab610ebbd031faa96d83fd697d5d7ad3e3ea) - Claude Code agents on a provider now offer the effort levels models.dev lists for their model, and with none picked start at `high` rather than at the level in Claude Code's own settings, which the model may not take.

- [`d564ab6`](https://github.com/Levix0501/hoot/commit/d564ab610ebbd031faa96d83fd697d5d7ad3e3ea) - Claude Code agents on a provider now tell Claude Code their model's context and answer limits from models.dev, so Claude Code no longer warns that it does not recognize the model, no longer runs a smaller model as if it took a million tokens, and no longer cuts answers off at 32,000 tokens.

- [`d564ab6`](https://github.com/Levix0501/hoot/commit/d564ab610ebbd031faa96d83fd697d5d7ad3e3ea) - A Claude Code agent on a provider can now map Opus, Sonnet, Haiku, Fable and subagents to models of its provider, each running the agent's own model until mapped to another.

## 0.1.0-alpha.31

### Patch Changes

- [`9473745`](https://github.com/Levix0501/hoot/commit/9473745e1b52f7e7da5cc7d86c46090a9ac0ea2e) - Claude Code agents on Default now run their provider's default model rather than one saved in Claude Code's settings, and provider settings in a project's `.claude` settings no longer slip into them.

- [`fc7fb58`](https://github.com/Levix0501/hoot/commit/fc7fb5844211f4834b7324ce564b68e7feebdd44) - Hoot no longer reads Claude Code's own settings for a global provider, makes an agent of them or writes them: Claude Code agents are made by hand, and `/model` saves its pick for Claude Code outside Hoot again, as Claude Code does, without changing Hoot's other sessions.

- [`3b8e538`](https://github.com/Levix0501/hoot/commit/3b8e53871cfe036b57cbaf26f66bb04b809a34b8) - The Providers page now lists the providers Hoot knows to add, makers of models and gateways, each at the addresses its documentation gives, which the form shows rather than asks for, with its models to tick from models.dev, which Hoot reads once a day; Amazon Bedrock and Vertex AI run Claude Code through its own support for them, and Claude Code is told of a model's million tokens of context by itself.

- [`e812813`](https://github.com/Levix0501/hoot/commit/e8128132ed5d35fefc1c89c9a4b4244ed0541319) - On the Agents page, an agent's provider now sits in its title row, next to its ⋯, instead of inside its command, which the provider is not part of.

## 0.1.0-alpha.30

### Minor Changes

- [`fb6c88a`](https://github.com/Levix0501/hoot/commit/fb6c88af7d3eedde6a29560c52a42b97e465c8c8) - Codex agents run on your providers too, at their Responses addresses, each session on its own provider without changing config.toml, and Codex's global provider shows and changes on the Providers page.

- [`d9264b5`](https://github.com/Levix0501/hoot/commit/d9264b5a13d55ee9264b120d95af636fa85a812e) - Agents now run on model providers: a new Providers page keeps your keys for DeepSeek, Kimi and others along with each tool's global provider, and the Agents page makes agents of Claude Code and a provider, each in the new session menus with the provider's mark on its icon.

- [`d5c3327`](https://github.com/Levix0501/hoot/commit/d5c3327f32796eb8159381ab56424f67422e705f) - OpenCode agents run on your providers too, from OpenCode 2 on: Hoot writes them into OpenCode's configuration, starts each new chat on its agent's model and effort, and the session's icon follows a switch made with /models.

### Patch Changes

- [`08491a4`](https://github.com/Levix0501/hoot/commit/08491a48528f4c5736b539f9eb854e4633ab0cba) - Task boxes in issue descriptions and Markdown previews line up with their text, tables in Markdown previews get notra-editor's own cell padding, and in dark mode the description of a new blocking or blocked-by issue no longer sits on a darker box.

- [`391655a`](https://github.com/Levix0501/hoot/commit/391655a0e89f95bca93679310634f9ada0db6bd5) - Moving the Issues window is smooth again: open, it no longer stays put until the pointer stops, and open or closed it keeps up with the pointer.

- [`b738354`](https://github.com/Levix0501/hoot/commit/b738354d063075ab9a79d563835aeca3a2f2f582) - /model in a Claude Code session of Hoot's now changes that session alone, which goes on with the model picked when it is opened again, and no longer the model your other sessions and Claude Code outside Hoot start with.

- [`dfbc8f3`](https://github.com/Levix0501/hoot/commit/dfbc8f3520706c2cfa10e048cd1ec3263a39462d) - The New issue dialog has a new look: the project at the top, a larger title over a roomier description with block handles, the status and the priority beside Create issue, and no Create more switch.

## 0.1.0-alpha.29

### Patch Changes

- [`2672b64`](https://github.com/Levix0501/hoot/commit/2672b6426832bb733135447b53896343303f7a45) - The Issues window has a new look: issues grouped by status, one line each, and a note whose title is typed apart from its description, where `/` inserts blocks and Esc on the `/` menu no longer closes the window.

- [`9b10bc5`](https://github.com/Levix0501/hoot/commit/9b10bc5432771a20ea29fda34c81371fd34b8def) - In the Issues window, right-click an issue to change its status, or drag it into the group of another status.

## 0.1.0-alpha.28

### Patch Changes

- [`9f00b68`](https://github.com/Levix0501/hoot/commit/9f00b6840d3ccfeb0f69569ece623ad3f2744939) - An Issues window now floats at the bottom right of every page, where you note an issue as in a chat, its first line the title, and drag one onto a running agent's terminal to paste it into the agent's input without sending it; drag the window anywhere, and it stays there.

- [`3c69e71`](https://github.com/Levix0501/hoot/commit/3c69e7108fe62db738c1e2f1ed9f6b50a4be4ff6) - Issue descriptions are now written in the same editor as Markdown files in the file panel, with a `/` menu of blocks and a toolbar over selected text, and what you leave alone keeps its Markdown exactly as it was.

- [`8ac4afc`](https://github.com/Levix0501/hoot/commit/8ac4afc0e154bc68cbe95ef1157e91253c67a47e) - The built-in spec-driven workflow is paused for now, and with it the paper plane that started Claude Code on an issue in a worktree of its own: hand issues to agents by dragging them from the Issues window, and the labels it gave issues stay as ordinary ones you can change.

## 0.1.0-alpha.27

### Patch Changes

- [`9c61953`](https://github.com/Levix0501/hoot/commit/9c619536b51980cdff1f6bb6e344fd66b516c7ef) - The file panel now opens Markdown files formatted, where you edit them as they show and pictures you paste are saved next to the file, while what you leave alone keeps its Markdown exactly as it was, with a button right of the tabs that switches to their source and back.

## 0.1.0-alpha.26

### Patch Changes

- [`60fcd34`](https://github.com/Levix0501/hoot/commit/60fcd34c5ed85004c2a4fc1c88e3685fd19a36e3) - Files and folders dragged from Finder (File Explorer on Windows) onto a session's terminal now paste their paths into it, quoted as a terminal app quotes them, so an agent such as Claude Code, Codex or OpenCode can take a dropped picture as an attachment.

- [`7e0e320`](https://github.com/Levix0501/hoot/commit/7e0e320399a00fcc4de575914c0cb666315c308d) - The file panel now slides in from the window's right edge and back out when you show or hide it, or drag its edge far enough to hide it, and slides back to its default widths when you double-click one of its edges, as the sidebar does at the left edge, instead of appearing, disappearing or resizing at once.

## 0.1.0-alpha.25

### Patch Changes

- [`90d3870`](https://github.com/Levix0501/hoot/commit/90d3870a763fd73432a518d6ca51a088cf06b34b) - Advanced in the New Worktree dialog no longer closes by itself when you open it while the dialog is still looking for branches and inner repositories.

- [`108c369`](https://github.com/Levix0501/hoot/commit/108c369eaf53a5b076b5d1d8b831467571cd74a9) - The file panel keeps the width it shows when you let go of an edge dragged as far as it goes, instead of widening once the window has more room.

- [`092bb94`](https://github.com/Levix0501/hoot/commit/092bb945472c46add2ae68e589426894b994067f) - The file panel now shows PNG, JPEG, GIF, WebP, AVIF, BMP and ICO images instead of saying they are not text, and opens SVG files as images too, with a button right of the tabs that switches to their source and back.

- [`f2ea4a4`](https://github.com/Levix0501/hoot/commit/f2ea4a4fd6d59bbc82af49f14765da2735dde25e) - Dragging the file panel's left edge far enough to the right hides the panel, as dragging the sidebar's edge hides the sidebar, and dragging it back in the same drag shows the panel again.

- [`5a7743b`](https://github.com/Levix0501/hoot/commit/5a7743bc5c3591176c45ec921ea2ac715b1cd95e) - The New Worktree dialog now lists nested repositories in a tree by folder, and a folder's checkbox, or the one beside Nested repositories, includes or leaves out all the repositories in it at once.

## 0.1.0-alpha.24

### Patch Changes

- [`7576204`](https://github.com/Levix0501/hoot/commit/7576204b586eb2818189a1841ad18886e5ba12cd) - Terminal in New Session ▸ and the `+` menus now opens a terminal tab inside Hoot, running your default shell in the worktree or project folder, instead of opening the system's terminal.

## 0.1.0-alpha.23

### Patch Changes

- [`4f8f7b0`](https://github.com/Levix0501/hoot/commit/4f8f7b056062ba5110494d29650d8b1734ae0da3) - `Delete ▸` in a worktree's right-click and `⋯` menus now hands the deletion to the agent you pick, telling it to delete the worktree and its branch, instead of Hoot checking the worktree and deleting it after a confirmation; a worktree deleted outside Hoot, as by that agent, now leaves the sidebar within a second.

- [`88d8f68`](https://github.com/Levix0501/hoot/commit/88d8f68c65d16fc2832cdf0c9bee72716f1155c9) - A worktree's tabs now show only the sessions open in it, chats get tabs of their own with a `+` that starts another chat, and a tab, like the row of an open session or chat in the sidebar, shows a × in place of its light while you point at it; a session or chat you close stays in the sidebar, where clicking it opens it again with its tab last, and closing the tab you are on shows the one next to it.

- [`887f76c`](https://github.com/Levix0501/hoot/commit/887f76ccf891505f7e410881c52afe825903e9b0) - New Session ▸ and the `+` menus now end with Terminal, which opens the system's terminal in the worktree or project folder (Terminal on macOS, the default terminal application on Windows); the `+` therefore always opens its menu, also with a single agent.

## 0.1.0-alpha.22

### Patch Changes

- [`10a58aa`](https://github.com/Levix0501/hoot/commit/10a58aaf4afde1747feb8280f69b0eb2389092a8) - Collapsed projects, worktrees, Local rows and the Projects and Chats groups now show a light whenever they hold sessions, not only when one needs you: a session that needs you still comes first, then one at work, then an idle or running one.

- [`a6060f7`](https://github.com/Levix0501/hoot/commit/a6060f79f42db3e5ee452cfab5f2a7515e1c326e) - `Merge into <branch> ▸` now hands the merge to the agent you pick straight away, telling it only which branches to merge into which, and leaves it to the agent how to merge and what to do about uncommitted changes, sessions still running in the worktree, a lock, a HEAD on no branch, a merge or rebase in progress or nothing left to merge, which Hoot no longer checks first.

- [`93b3975`](https://github.com/Levix0501/hoot/commit/93b3975ac5ebbda02263ea88094bb027c7a29bd5) - New Worktree… in a worktree's right-click and `⋯` menus makes a new worktree from that one: it starts from the branch the worktree has checked out, with the same nested repositories, each from the branch it has checked out there.

- [`1edf6aa`](https://github.com/Levix0501/hoot/commit/1edf6aae7a2c3bd0856d4265064007e9aabda36f) - The icons beside the Projects and Chats titles are now 14px, as large as their chevrons, rather than 16px.

- [`823af37`](https://github.com/Levix0501/hoot/commit/823af37e684502087ff8fdb3259c49ce598f66fa) - Deleting a worktree no longer spins forever: `.asar` files, such as the one in an Electron project's dependencies, are deleted like any other file, and a file that cannot be deleted is named within seconds, with the worktree kept to delete again.

## 0.1.0-alpha.21

### Patch Changes

- [`78c5a3d`](https://github.com/Levix0501/hoot/commit/78c5a3db7e59499a0829f893ec5fa851515b4a5c) - Checkboxes, such as Don't ask again when closing a running session, switch at once when ticked or cleared instead of briefly showing a blank box or a faded tick.

- [`e638f1d`](https://github.com/Levix0501/hoot/commit/e638f1d498162f5ca4a4898f8c558194cd1d63eb) - A file panel beside the terminal, shown and hidden with ⌘⇧E, lists the session's folder as a tree and opens its files to edit: edits save 3 seconds after you stop typing or at once with ⌘S, a file an agent changes updates in place, and when an agent changes a file with your unsaved edits, Hoot shows both versions and lets you pick which to keep.

- [`b5b997b`](https://github.com/Levix0501/hoot/commit/b5b997b712e1e0928e2d0cbf83d3f902fc25a705) - The last tab's close button responds to the pointer again, and pressing the first tab's icon no longer drags the window.

- [`495b74a`](https://github.com/Levix0501/hoot/commit/495b74ac28e10c28cd00a27bb7271c400e1e341d) - Rename… in a tab's right-click menu can be clicked even where the menu covers the window's top row.

## 0.1.0-alpha.20

### Patch Changes

- [`9ff37fc`](https://github.com/Levix0501/hoot/commit/9ff37fc2e7813abc3e9f8f414ec62d03660fb429) - Deleting a worktree goes on in the background once confirmed: the confirmation closes at once, the worktree's row shows a spinner until it is gone and starts nothing meanwhile, Hoot speaks up only when it could not delete it, and quitting asks first while one is being deleted.

- [`9a5bfeb`](https://github.com/Levix0501/hoot/commit/9a5bfeb1883f0f396336bf8c4b6c6dedbd7d01dd) - Clicking Projects or Chats in the sidebar collapses or expands that group, which Hoot remembers, and a collapsed group still shows the light of the session that needs you most.

- [`eb387ca`](https://github.com/Levix0501/hoot/commit/eb387caa44fbeecc5768aeb81637c087b8be441d) - A line across the sidebar sets Settings apart from the list above it.

- [`dabedcd`](https://github.com/Levix0501/hoot/commit/dabedcd02ca8de50f4bcc3ecf3ef170454e7870f) - The interface is set in the system font (San Francisco on macOS, Segoe UI on Windows) instead of Geist.

- [`036a1da`](https://github.com/Levix0501/hoot/commit/036a1da0d434877f8d1e23fec7fbcdeadb5a64e0) - The window's top row is a little taller.

- [`cd24313`](https://github.com/Levix0501/hoot/commit/cd24313ca98032b02fb96fca8e2d04863c11ea5c) - On Windows, Hoot's Git commands take paths longer than 260 characters, so deleting a worktree with a deep `node_modules` no longer fails partway, its files are deleted without following or leaving behind the links pnpm makes, and a deletion that stops partway, as when a file is in use, leaves a worktree that can be deleted again.

## 0.1.0-alpha.19

### Patch Changes

- [`365d8f1`](https://github.com/Levix0501/hoot/commit/365d8f1b55fa04a40fd33395370c7e7478570c50) - Claude Code now picks the id of each new conversation itself and reports it to Hoot through the hooks Hoot already gives it, so a session follows the conversation you send messages in; with Claude Code's hooks turned off, a new Claude Code session is no longer kept once its agent ends, and its conversation can still be resumed in Claude Code.

- [`790c085`](https://github.com/Levix0501/hoot/commit/790c085e7d6d18fe4b841430e4cdc174a569d6bf) - A worktree whose folder was deleted, or that Git no longer lists, is cleaned up with its saved sessions when Hoot next reads the worktrees, instead of staying as a Missing row; one with open sessions, a locked one, or one in a project folder on a disk that is not connected stays as missing, and Remove, now available on every missing worktree, closes its open sessions first.

- [`fe1ea78`](https://github.com/Levix0501/hoot/commit/fe1ea789c3a0fa520e41e5bbf19855a35050c5c0) - The confirmation before closing a running session has Don't ask again, and Confirm before closing on the Agents page turns asking on or off; quitting, restarting to update and deleting still ask as before.

- [`cf91bcf`](https://github.com/Levix0501/hoot/commit/cf91bcf97cf21f6d4058f571ef30c2a8467c8992) - Codex 0.148 and later tell Hoot which conversation each Codex session is in, through a hook Hoot gives them on the command line that Codex asks you to trust once, so that Codex sessions side by side in one folder, and Codex run outside Hoot in that folder, no longer take each other's conversations; without that trust Hoot still finds a session's conversation in Codex's records when the agent ends, now skipping ones that never got a message.

- [`923d5d7`](https://github.com/Levix0501/hoot/commit/923d5d7cf4720e197ab3766a9ade79c03d344329) - When a worktree's branch is merged into the branch checked out in the project folder, its Delete confirmation offers to delete that branch too, checked by default.

- [`8b8aba7`](https://github.com/Levix0501/hoot/commit/8b8aba78b8b0d921df397a948866bd013be6a5ea) - A saved session or chat can be deleted from its context menu: after asking, Hoot ends its agent if it runs and removes it for good, leaving the agent's own record of the conversation as it is, and moves a Codex or OpenCode chat's own folder to the Trash.

- [`e86804f`](https://github.com/Levix0501/hoot/commit/e86804f7bc10fd579fe54e93722f84571e296d25) - A worktree can be deleted while sessions run in it: the confirmation lists them, and Hoot ends them before it deletes the worktree, with whatever they changed meanwhile.

- [`f41c7f6`](https://github.com/Levix0501/hoot/commit/f41c7f652ed470330990e801b44270967c00bda7) - A worktree's right-click and `⋯` menus have `Merge into <branch> ▸`, which starts a Local session where the agent you pick merges the worktree's branches into the project folder with `git merge`, once Hoot has checked that nothing stands in the way.

- [`e370a97`](https://github.com/Levix0501/hoot/commit/e370a9743a62d0f0dbab89a1ce428f93cba14ffe) - On Windows, a project's right-click menu no longer has New Session, which started a session in the project's folder that Hoot did not keep.

- [`8a4bbd6`](https://github.com/Levix0501/hoot/commit/8a4bbd640944670a5ce909614414b1ac9cc315ed) - OpenCode now picks the id of each new conversation itself, so that new OpenCode sessions start with OpenCode 1.x too, and an OpenCode session goes on only to a conversation that started while its agent ran and got a message, never to a fork you sent nothing in or to one started while Hoot was not running.

- [`4f1c592`](https://github.com/Levix0501/hoot/commit/4f1c5920a86cc3cffa8cd0d659440cb7ea6fad13) - OpenCode 2.0.6 and later now tell Hoot which conversation each OpenCode session is in, through a plugin Hoot gives them in an environment variable, so that OpenCode sessions side by side in one folder, and OpenCode run outside Hoot in that folder, no longer take each other's conversations, and OpenCode's own tab strip no longer shows in Hoot's sessions.

- [`1ef6d7c`](https://github.com/Levix0501/hoot/commit/1ef6d7ceed8fc84a62686abcfb07e27da471ad8f) - A project's right-click and `⋯` menus have New Local Session, which starts an agent in the project's own folder without a worktree; those sessions are kept below the project's Local row, which shows the folder's current branch.

- [`cff93f4`](https://github.com/Levix0501/hoot/commit/cff93f48d1a5958bb91cbdc1998f8a81546b535f) - A session's page shows a tab at the top for each session open in its project or worktree, which you click to switch to it, drag to reorder the tabs (switching sessions with the keyboard follows that order), double-click to rename it, and close with its × or a middle click.

- [`2d4e210`](https://github.com/Levix0501/hoot/commit/2d4e210ecea21923b4a19c2eea8ca153eea45729) - The rows of the sidebar keep their icons closer to their names.

- [`313dd88`](https://github.com/Levix0501/hoot/commit/313dd88f228e1e8d62cda5023929fc609887f492) - The agent icons of the sessions in the sidebar are smaller, in proportion to their smaller names.

- [`4a40a49`](https://github.com/Levix0501/hoot/commit/4a40a4913d4b72da4b4c5003773620062bb047a9) - Starting another conversation in a session, as with `/clear` or `/new`, no longer adds a session to the sidebar: the session goes on in the new conversation once a message is sent there, keeps the name you gave it, and no longer lists the conversation it left, which stays in the agent's own history.

- [`6be412d`](https://github.com/Levix0501/hoot/commit/6be412db60d4b79ea5e15b7c466737a51330a146) - A right click on a tab opens the same menu as on its session's row in the sidebar, to rename, close or delete the session from there.

- [`7862d79`](https://github.com/Levix0501/hoot/commit/7862d793148d09967e5c951a904de03a751684cc) - A `+` right after a worktree's tabs starts another session in the worktree, with an agent picked from its menu, and stays in view while the tabs scroll.

- [`40e2f66`](https://github.com/Levix0501/hoot/commit/40e2f668a1a395fdd6027319d9813a74b9aead88) - A worktree's tabs also show its saved sessions that are not running, without starting them: such a tab has no light, and clicking it continues its session as its row in the sidebar does.

- [`e6d4fd6`](https://github.com/Levix0501/hoot/commit/e6d4fd690c94bd5eb868a43c8cda0ae5c3c216ff) - A worktree's row in the sidebar shows a chevron instead of a package icon, which turns down as the worktree expands and back as it collapses.

- [`0cd5362`](https://github.com/Levix0501/hoot/commit/0cd5362f923cc0278d744f21ea6ea65785368d3e) - The `+` on a worktree's row opens a menu of the agents to start a session with, or starts the only agent you can use at once.

## 0.1.0-alpha.18

### Patch Changes

- [`8cab827`](https://github.com/Levix0501/hoot/commit/8cab827b266763be15ddf8acdd2de9b84a5381ca) - The keyboard focus no longer jumps into the terminal behind an open dialog or menu, as it did after New Worktree… or Delete… in a right-click menu, a right click on another row, or choosing an agent in the New Worktree dialog.

- [`72d2d4f`](https://github.com/Levix0501/hoot/commit/72d2d4f7d6c6b052c7c705de76d88996a61f31c3) - A click outside an open menu only closes it, instead of also clicking what it lands on, such as a row or a button in the sidebar.

- [`57a04ae`](https://github.com/Levix0501/hoot/commit/57a04aea1c2ddb66462a644fabb0d38d9bea03fa) - The Add Project button shows only while you point at the Projects title, and the Chats title starts chats like New chat: with a button that shows the same way, or with an agent picked from its right-click menu.

## 0.1.0-alpha.17

### Patch Changes

- [`6f36076`](https://github.com/Levix0501/hoot/commit/6f3607670792a1de39e25edde046e1d4c210fe94) - The sidebar insets worktrees and their sessions less, shows session names smaller and lighter, and spaces every row like Issues and New chat.

## 0.1.0-alpha.16

### Patch Changes

- [`a969373`](https://github.com/Levix0501/hoot/commit/a96937329d7eb25b6dd27e798c1b3c3ed9826c44) - Every row in the sidebar spans its full width, with a worktree's sessions inset below it instead of beside a line, and a click collapses or expands a worktree as it does a project, showing a closed or an open package and, while collapsed, the light of its session that needs you most.

- [`9d0ca2c`](https://github.com/Levix0501/hoot/commit/9d0ca2c9e1c72cc2021ef00e82c5f472c5291a60) - In the sidebar, session lights sit at the right end of their rows and a waiting session's light pulses; a project no longer counts its open issues, and its light gives way to its buttons while they show; and a worktree shows a package icon and its name on one line, without the branch, with its `⋯`, now the same menu as a right click, and a `+` that starts a session with the default agent showing only while it is pointed at.

- [`a969373`](https://github.com/Levix0501/hoot/commit/a96937329d7eb25b6dd27e798c1b3c3ed9826c44) - Pointing at the sidebar's rows, lights and buttons no longer shows tooltips.

## 0.1.0-alpha.15

### Minor Changes

- [`aec4c65`](https://github.com/Levix0501/hoot/commit/aec4c653768b0ba9b1743fb56485a70ced60e8bc) - Adding a folder that is in no Git repository, or in one without a commit, asks before Hoot initializes it and commits its files.

- [`aec4c65`](https://github.com/Levix0501/hoot/commit/aec4c653768b0ba9b1743fb56485a70ced60e8bc) - The `+` on a project opens a New Worktree dialog that names the worktree, picks its agent and sets its base branches under Advanced, and the sessions you start in a worktree are kept to continue after the agent exits or Hoot restarts.

### Patch Changes

- [`9a48163`](https://github.com/Levix0501/hoot/commit/9a4816367e8382ce1609bedbdd60cfc4123a186c) - A working chat's spinner in the sidebar is the size of a session's light and turns in place, instead of growing to the size of a menu icon and wobbling as it turned.

- [`42c582c`](https://github.com/Levix0501/hoot/commit/42c582cdef2b40f43ad7927137365e66cba796f0) - A collapsed project in the sidebar shows a closed folder, and **New chat** shows a pencil with sparkles.

- [`f9eafc2`](https://github.com/Levix0501/hoot/commit/f9eafc25fbb623121ad5fb44b9a180468bc7a18f) - The sidebar's rows are 30px tall with 10px rounded corners, regular-weight labels and icons in the row's text color; Issues and New chat sit 1px apart, a project's hover buttons no longer include Issues and put **New Session** at the right with **More Actions** beside it, and an empty Chats group says **No chats**.

## 0.1.0-alpha.14

### Minor Changes

- [`7159434`](https://github.com/Levix0501/hoot/commit/715943492af58ffbd7ef8f812de4646c41a58bd2) - The Agents page has a Default agent picker above YOLO mode, and marks the agent it picks Default in the list.

- [`bc16d08`](https://github.com/Levix0501/hoot/commit/bc16d08ff5c1999b50eb701689124e820da3e2e5) - New chats in the sidebar start an agent without adding a project, keep the conversation across restarts, and continue it where it left off.

### Patch Changes

- [`195280c`](https://github.com/Levix0501/hoot/commit/195280c523a4ba84513652bd0021290ba9e84ba8) - Installs and updates on the Agents page no longer offer Cancel once they have started, since it only took effect after the download had finished; one still waiting its turn can be cancelled as before.

- [`da0db96`](https://github.com/Levix0501/hoot/commit/da0db9610cad7bd0093e4ca2b30d13f98f2291e2) - After Hoot starts, the settings now open on Agents, the first page in their list, instead of Appearance.

## 0.1.0-alpha.13

### Patch Changes

- [`c8c6a07`](https://github.com/Levix0501/hoot/commit/c8c6a07a6a5bf95fbd440cdeb55e0ac4721697ff) - On Windows, the Agents page no longer flashes console windows while it checks the agents, as it did twice for a Codex installed with npm.

## 0.1.0-alpha.12

### Patch Changes

- [`0556f68`](https://github.com/Levix0501/hoot/commit/0556f6808b0de405a698c8368b251bf7ff6d33e9) - Agents now comes first in the list of the settings' pages, above Appearance.

## 0.1.0-alpha.11

### Minor Changes

- [`ec7eccd`](https://github.com/Levix0501/hoot/commit/ec7eccd811e0ad5f0968190a9293730521849a34) - The Agents page now shows each agent's new-session command and lets you edit it in place: a global YOLO mode switch, model and effort choices read from each agent's own configuration, extra arguments, and a per-agent enable switch. Detection runs when the page opens, and updates and installs report failures in a dialog with the command, exit code and output.

### Patch Changes

- [`18a1186`](https://github.com/Levix0501/hoot/commit/18a1186a06f5a145df1f7cdb6b324a7d7d9dc007) - Every spinner now looks the same and turns once a second, and on a Retina screen it keeps turning smoothly while Hoot is busy.

- [`ad1806c`](https://github.com/Levix0501/hoot/commit/ad1806c293354ba604da98c8b4426a0b386fbf68) - Pressing Esc to close a dropdown list in the settings no longer leaves the settings.

- [`08e8265`](https://github.com/Levix0501/hoot/commit/08e82654ef36a03af005c2b5969914923f86020c) - Settings pages are wider: their content now spans up to 768 pixels.

## 0.1.0-alpha.10

### Patch Changes

- [`1f8cabb`](https://github.com/Levix0501/hoot/commit/1f8cabb33614df4c2a6402f673b2aa2e7d26b7fb) - A session's row in the sidebar no longer shows a close button when you point at it; close a session with **Close** in its context menu, the button in the session header, or **File > Close Session**.

- [`033ee79`](https://github.com/Levix0501/hoot/commit/033ee79f69face1cac95593cf669298bf5dd1854) - Renaming a session, by double-clicking it or with **Rename…** in its context menu, now opens a dialog for the new name instead of a field in the sidebar.

- [`8b14c03`](https://github.com/Levix0501/hoot/commit/8b14c03ecf7a133700921e76b584a2aa4239cf37) - A session's header now shows only the session's name, without the project and worktree it runs in, which the sidebar already shows.

## 0.1.0-alpha.9

### Minor Changes

- [`60ec1e2`](https://github.com/Levix0501/hoot/commit/60ec1e2b1ec3e4690cbacc0e8584045a95a1d338) - The Agents page shows on Install and Update the command each runs, and says beforehand when it cannot work: when an agent that runs on Node.js needs a newer Node.js than yours, or when you cannot write to the npm folder of the installation to update.

- [`0bd98f9`](https://github.com/Levix0501/hoot/commit/0bd98f96350aa2a00dbeae1c61cd78e925a4948d) - Hoot no longer comes with npm or a `node` of its own: on macOS, as on Windows, Install uses your npm, and where there is none it can install with, the Agents page says whether Node.js and npm are missing or npm's global folder isn't writable; agents an earlier Hoot installed in `~/.hoot/agents` are no longer used.

- [`d487642`](https://github.com/Levix0501/hoot/commit/d487642924526e7fa13c658d919a115160a07755) - A light left of each session's tool icon now shows what the session is doing, and for Claude Code whether it is working, waiting for you, done while you were away, idle or stopped by an API error; the session header shows the same, and a collapsed project shows the sessions in it that need you.

### Patch Changes

- [`1b8889c`](https://github.com/Levix0501/hoot/commit/1b8889c555986416bcfa278a0239f6bdcc2def98) - On Windows, when an agent or npm takes too long to report its version or its global folder, Hoot also ends the programs it started, instead of waiting for them before the Agents page shows what it found.

- [`546349e`](https://github.com/Levix0501/hoot/commit/546349edbf5390c5c2717ebb30425a403172b737) - On Windows, creating a worktree, also to start work on an issue, no longer fails with "git exited with code 0" once Git has made it, and Hoot lists the inner repositories of a worktree and deletes them with it, along with the worktrees made inside it.

## 0.1.0-alpha.8

### Minor Changes

- [`4777f36`](https://github.com/Levix0501/hoot/commit/4777f36188b3fa9283d754f1179db13b0a0c2c7d) - Programs in a session can put text on the clipboard with OSC 52, the sequence Claude Code and other terminal programs copy with, also over SSH. They cannot read the clipboard.

### Patch Changes

- [`04bda73`](https://github.com/Levix0501/hoot/commit/04bda73899ddbb38e6d0ab568cc0c317d39beab0) - On Windows, the paths of nested repositories use `/`, as those of submodules do, and deleting a worktree removes a nested repository inside another one first, and no longer counts it as an uncommitted change of the outer one, or a populated submodule in a subfolder as a foreign repository.

- [`5c419e7`](https://github.com/Levix0501/hoot/commit/5c419e71ba360b55c7a0ff40129de8f5427455c3) - The new worktree dialog fits in the window however many nested repositories and submodules a project has: its fields scroll between its title and its Cancel and Create buttons, and a long list of submodules that stay empty scrolls on its own, instead of the dialog spilling past the top and bottom of the window.

- [`4d55273`](https://github.com/Levix0501/hoot/commit/4d55273b25f94bbdcfaf42034fad78b163dfb7e3) - The resize cursor stays for the whole of a drag of the sidebar's edge, also as the sidebar slides out and back in when the edge is dragged past its narrowest width.

- [`aa46d1f`](https://github.com/Levix0501/hoot/commit/aa46d1f353317aefbfdc586fdda92771346168a6) - On Windows, Ctrl+C copies the text selected in a session's terminal, and interrupts the program as before when nothing is selected, and Ctrl+V pastes instead of reaching the program as a control character. Ctrl+Shift+C and Ctrl+Insert copy too, as in Windows Terminal.

- [`50636b1`](https://github.com/Levix0501/hoot/commit/50636b136317091b8b0d2b1bb1580efe090a0bd3) - On Windows, a session's output no longer breaks up when the terminal changes width, as when the sidebar is shown or hidden: lines are no longer repeated, cut short or moved to the end of other lines.

## 0.1.0-alpha.7

### Minor Changes

- [`3d7a29e`](https://github.com/Levix0501/hoot/commit/3d7a29e6d0c15f21a8828e32541d9ae89f70eec7) - Starting work on an issue now takes it through a built-in workflow of Scope, Design and Implement, in which the agent reports each step with `hoot step report` and the issue's page shows the step it is at and what each step found, and lets you report a step yourself or start over.

- [`cfa8851`](https://github.com/Levix0501/hoot/commit/cfa88515ab2293e8347c5a0200e17abaa8052b72) - The built-in workflow now goes on to a Design step: the start button of an issue at `ready to design` starts it, the issue gets `designing` once its session has started, and the agent interviews you until every decision about the issue is settled, then sums up what was settled and stops.

- [`2dcf402`](https://github.com/Levix0501/hoot/commit/2dcf4023ea080be6de203c7a667c44eaf6d9f1de) - Issues can now be blocked by other issues, as in Linear and GitHub: an issue's page lists what it is blocked by and what it blocks, Blocked by… and Blocking… in its menus add a dependency or create an issue with one, the list shows how many issues each waits on and blocks, and hoot adds and removes dependencies with `issue create` and `issue edit`, shows them in `issue view` and `--json`, and splits an issue into sub-issues with dependencies with the new `issue split`.

- [`7cd733f`](https://github.com/Levix0501/hoot/commit/7cd733f94232231537567a533b70e74581421b2b) - Issues now have labels, as in Linear, given and filtered on the list and the issue's page, managed on a new Labels page in the settings and with `hoot label`, and the built-in workflow's progress is the issue's label of the group Spec-driven, which the agent changes with `hoot issue edit` instead of `hoot step report`, writing a confirmed split back as sub-issues with `hoot issue create-batch` (formerly `hoot issue split`) so that the issue is completed once they are; an issue can have several sessions, opened with Start new session or `hoot session start`, cannot be started while it waits on other issues, and can be blocked by its parent or sub-issues.

- [`a64972b`](https://github.com/Levix0501/hoot/commit/a64972bbeaacc461c7780ad248f82d1f2d09005b) - Issues can have sub-issues, as in Linear: an issue's page lists its sub-issues with their progress and creates new ones in place, a sub-issue's page names its parent, the menus set, change or remove an issue's parent, and `hoot issue create --parent`, the new `hoot issue edit` and `hoot issue view` do the same from a session.

- [`ecd101a`](https://github.com/Levix0501/hoot/commit/ecd101ae04b24439704dd9b929515c26d8bf8382) - The built-in workflow now has a single step, Triage (label `triaging`), which judges whether an issue is one piece of work or several and then stops: one piece gets `ready to design` without asking you, and a split you confirm becomes sub-issues labeled `ready to design`, with the issue labeled `waiting on sub-issues`; the Design and Implement steps are gone for now.

### Patch Changes

- [`8b7ae30`](https://github.com/Levix0501/hoot/commit/8b7ae3006c8ffc56123288be466f30818fbfb10f) - Hoot now writes the files of an issue it sends to a session to `.hoot/tmp` in the issue's worktree, a folder Git ignores, instead of the system's temporary folder.

- [`0680a85`](https://github.com/Levix0501/hoot/commit/0680a85e62f26a7ebe3b9986f09441b3ce76d34b) - The icons of Claude Code, Codex and opencode are now their own marks: Claude Code's in its orange, Codex's blossom and opencode's logo in the grays of the theme.

## 0.1.0-alpha.6

### Patch Changes

- [`efb4237`](https://github.com/Levix0501/hoot/commit/efb4237d697243ef1230fc3df2ae10549e69262f) - On Windows, the settings have the Agents page: Claude Code, Codex and OpenCode are installed and updated with the npm of the computer's Node.js, showing their versions and the latest ones, as on macOS.

- [`4c6bbea`](https://github.com/Levix0501/hoot/commit/4c6bbeaae65c6a3b2218772ec064cff29957d03a) - Confirmation dialogs keep what names what they ask about inside their frame: the close-session confirmation wraps a session's long name, such as the path a shell session is named after, and the delete-issue confirmation wraps a long issue title, instead of their text and buttons spilling out past the dialog's rounded edge.

- [`2505b7a`](https://github.com/Levix0501/hoot/commit/2505b7a104a1084fd3a9e1e2aa57e67287cedcb8) - OpenCode is installed and updated from its new npm package, `@opencode/cli`. On an OpenCode installed from the old `opencode-ai` package, the row says to update it the way you installed it.

## 0.1.0-alpha.5

### Patch Changes

- [`ed1b594`](https://github.com/Levix0501/hoot/commit/ed1b5948298d25e959e75cad8f5aadb01db840a4) - On Windows, closing a running session or quitting Hoot ends the session's processes at once, instead of waiting about 4 seconds and leaving them running.

- [`075818b`](https://github.com/Levix0501/hoot/commit/075818b2ccfa4d3e160eb54adda1a28479ddc9e2) - On Windows, closing a session also ends the programs started in it that keep running in the background, such as a dev server that Claude Code started, as quitting Claude Code with Ctrl+C does, instead of leaving them running.

## 0.1.0-alpha.4

### Minor Changes

- [`f0ab03e`](https://github.com/Levix0501/hoot/commit/f0ab03efbf83b70d91439bc81f93dc8f180ba5be) - A new About page in the settings shows Hoot's version and what it runs on, checks for a newer version whenever it is shown and downloads it on request, and About Hoot in the macOS menu opens it.

### Patch Changes

- [`f7d0d80`](https://github.com/Levix0501/hoot/commit/f7d0d806236b0af4a093b77b804de053a21dc1df) - The previews on the Appearance page no longer show a prompt with an agent's command in their terminal.

- [`5bc49fa`](https://github.com/Levix0501/hoot/commit/5bc49fa6044f462186eb6a92d565149de7aac4ce) - The rows of the settings' list of pages stand apart, so that the selected page's row and a hovered one next to it no longer run together.

## 0.1.0-alpha.3

### Patch Changes

- [`d6e61ec`](https://github.com/Levix0501/hoot/commit/d6e61ecf3e83bd7351100b93d5004ab5a55e7c55) - Starting Claude Code, Codex or OpenCode on Windows runs the installation found first on `Path`, one that npm or pnpm installed included, instead of exiting with code 2 or starting another one further down `Path`, such as an old `claude.exe`.

- [`5878dd0`](https://github.com/Levix0501/hoot/commit/5878dd025f578ddd0fb7437ded2becb4c7d50177) - On Windows, Hoot runs tools and Git in the environment it started with, which Windows gives every app: the new session menu no longer says that it could not read the login shell environment, and a Hoot started from Git Bash finds agents too.

- [`19df66e`](https://github.com/Levix0501/hoot/commit/19df66e18fb51189dc084b28dd5abbf299f1b790) - On Windows, a Shell session starts PowerShell: PowerShell 7 when it is on `Path`, or else the Windows PowerShell that comes with Windows, instead of failing to find `/bin/sh`.

## 0.1.0-alpha.2

### Minor Changes

- [`8001237`](https://github.com/Levix0501/hoot/commit/80012370479092e0b61d1ab0fb09f52aa8d3e5c0) - Any folder can be added as a project, not only one in a Git repository.

- [`aa91422`](https://github.com/Levix0501/hoot/commit/aa91422a9d672a30f5c2f04b0fc0b9eb3bf36cee) - On macOS, a new Agents page in the settings shows whether Claude Code, Codex and OpenCode are installed and up to date, and installs or updates them in a click, with your npm or with the one Hoot comes with.

- [`dccac0c`](https://github.com/Levix0501/hoot/commit/dccac0c8e21ca832a2d0c76d7c4f8b7ad9194b00) - The sidebar can be resized by dragging its right edge, from 240 to 520 pixels wide, and hidden by dragging the edge narrower than 120; double-clicking the edge gives it back its default width of 275.

- [`21b8261`](https://github.com/Levix0501/hoot/commit/21b8261eb912e3b7a2be4ee3a6e4303f3debac38) - Each open issue has a start button, at the end of its row and in place of Send to Claude Code on its page, that starts Claude Code on the issue in a worktree of its own, created for it when it has none.

### Patch Changes

- [`3880f12`](https://github.com/Levix0501/hoot/commit/3880f125791a1bfa2f137775c08f27272a80b2fd) - Adding a project on Windows works: Hoot finds Git on `PATH` instead of failing with `spawn /usr/bin/git ENOENT`.

## 0.1.0-alpha.1

### Minor Changes

- [`62e24b9`](https://github.com/Levix0501/hoot/commit/62e24b959aaf76633a72ff8be3850be1a799a88f) - When a newer version of Hoot is out, an Update button beside Settings downloads it and restarts Hoot with it.

## 0.1.0-alpha.0

### Minor Changes

- [`7bc8dc5`](https://github.com/Levix0501/hoot/commit/7bc8dc571524a3eaf9db06a9410c7d9f9b5761f2) - The first alpha of Hoot, a desktop app for running coding agents such as Claude Code, Codex and OpenCode on your Git projects, with worktrees and issues.
