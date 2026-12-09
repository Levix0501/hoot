<div align="center">
  <img src=".github/assets/icon.png" width="128" height="128" alt="Hoot">
  <h1>Hoot</h1>
  <p><strong>Run coding agents side by side, with issues and Git worktrees built in.</strong></p>
  <p>
    <a href="https://github.com/Levix0501/hoot/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/Levix0501/hoot?include_prereleases&amp;sort=semver&amp;label=release"></a>
    <a href="https://github.com/Levix0501/hoot/actions/workflows/release.yml"><img alt="Checks" src="https://img.shields.io/github/actions/workflow/status/Levix0501/hoot/release.yml?branch=main&amp;label=checks"></a>
    <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/Levix0501/hoot"></a>
  </p>
  <p>
    <a href="#download">Download</a> ·
    <a href="#getting-started">Getting started</a> ·
    <a href="CONTRIBUTING.md">Contributing</a> ·
    <a href="CHANGELOG.md">Changelog</a>
  </p>
</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/screenshot-dark.png">
  <img alt="Hoot's window: Claude Code and Codex sessions in the sidebar, each Claude Code session in a worktree of its own, beside the list of issues" src=".github/assets/screenshot-light.png">
</picture>

Hoot is a desktop app for developers who work with coding agents such as Claude Code, Codex and
OpenCode. Run as many agent sessions as you like in one window, keep track of the work as
Linear-style issues, and hand an issue to a running agent by dragging it onto the agent's terminal.

> [!NOTE]
> Hoot is in early alpha: expect rough edges and changes between versions. Windows support is a
> preview.

## Features

- **Every agent in one window.** Claude Code, Codex, OpenCode, Antigravity CLI and Pi run in
  embedded terminals, as many sessions at a time as you like. Sessions you are not looking at keep
  running.
- **Chats without a project.** Click **New chat** in the sidebar to talk to the default agent
  without adding a project. Hoot keeps the chat, and resumes its conversation after the agent exits
  or Hoot restarts.
- **See which agent needs you.** A light beside each agent's session tells you whether it is
  working, waiting for your answer, or done.
- **Issues, Linear-style.** Note what to do as local issues with statuses, priorities, labels,
  sub-issues and dependencies, and work through them from the keyboard.
- **Issues at hand.** The Issues window floats over every page: note an issue as you think of it,
  and drag one onto a running agent's terminal to paste it into the agent's input, ready to send.
- **A worktree for every task.** Point at a project, click `+`, and give the worktree a name or
  leave it blank for a random one. Agents work in parallel, each on a branch and in a folder of its
  own, and the sessions you start in a worktree are kept to continue after the agent exits or Hoot
  restarts. When you are done, pick an agent to delete the worktree and its branch.
- **Agents, managed.** Detect, install and update agents, and set each one's model, reasoning
  effort and extra arguments.
- **`hoot` for agents.** In every session, agents can read and update the project's issues with
  `hoot`, a command modeled on `gh issue`.

## Download

Download the latest version from [Releases](https://github.com/Levix0501/hoot/releases).

| Platform                   | File                       |
| -------------------------- | -------------------------- |
| macOS 13+, Apple silicon   | `Hoot-<version>-arm64.dmg` |
| macOS 13+, Intel           | `Hoot-<version>-x64.dmg`   |
| Windows 10+, x64 (preview) | `Hoot-Setup-<version>.exe` |

- **macOS**: open the DMG and drag Hoot to Applications. Hoot is signed and notarized.
- **Windows**: the installer sets Hoot up for your account only, without asking for administrator
  rights. It is not signed yet, so Microsoft Defender SmartScreen may warn you: click
  **More info**, then **Run anyway**. Windows blocks it while Smart App Control is on. For Git
  repositories, Hoot needs Git on `PATH`, where Git for Windows puts it.

Hoot updates itself: when a new version is out, an **Update** button appears next to **Settings**
at the bottom of the sidebar. To build Hoot from source, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Getting started

1. **Add a project.** Click the button next to **Projects** in the sidebar, or choose
   **File › Add Project…** (⌘O), and pick a folder. A folder inside a Git repository adds the whole
   repository.
2. **Start a session.** Point at the project and click `+`: name the new worktree, or leave the name
   blank for a random one, pick an agent, and Hoot creates the worktree and starts a session in it.
   An agent that is not installed yet can be installed from **Settings › Agents** with npm.
3. **Note the work as issues.** Click **Issues** at the top of the sidebar, then **New issue** (or
   press C).
4. **Hand an issue to an agent.** Open the **Issues** window at the bottom right, and drag an issue
   onto the terminal of a running agent: the issue lands in the agent's input, and you decide
   whether to send it.

On macOS, ⌘1 to ⌘9 switch between sessions, and ⌘[ and ⌘] go back and forward between pages.

## YOLO mode

> [!WARNING]
> YOLO mode is on by default: every new session starts its agent with the option that lets it act
> without asking for approval (`--dangerously-skip-permissions` for Claude Code and Antigravity CLI,
> `--dangerously-bypass-approvals-and-sandbox` for Codex and `--auto` for OpenCode). Turn it off in
> **Settings › Agents** to have each agent follow its own permission settings. Pi has neither: it
> never asks for approval.

## The `hoot` command

Every session Hoot starts can run `hoot`, which reads and changes the issues of the session's
project. Agents use it to report their progress on an issue, and you can run it in a terminal:

```sh
hoot issue list                                   # open issues of this project
hoot issue view 12
hoot issue create --title "Fix the login bug" --priority high
hoot issue edit 12 --add-label bug
hoot session start 14                             # hand #14 to Claude Code
```

Run `hoot --help` for every command and option.

## Privacy

- Your projects, issues and settings stay on your computer, in
  `~/Library/Application Support/Hoot` on macOS and `%APPDATA%\Hoot` on Windows. Worktrees go in
  `~/.hoot/worktrees`, and the folders chats run in, under `~/.hoot/chats`.
- Hoot collects no telemetry. It goes online to look for new versions, of itself on GitHub and of
  your agents on the npm registry, or for Antigravity CLI on Google's update server, to download
  updates and the agents you ask for, and once a day to read from models.dev which models the
  providers it knows offer.
- Hoot leaves your agents' configuration files alone: it passes its settings to each session on
  the command line, or to OpenCode in an environment variable. For an issue, it writes the issue to
  `.hoot/tmp` in the issue's worktree, which Git ignores.

## Contributing

Bug reports, ideas and pull requests are welcome: [open an issue](https://github.com/Levix0501/hoot/issues)
to report a bug or suggest a change. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build Hoot,
run its checks and send a change. Please report security vulnerabilities privately, as
[SECURITY.md](SECURITY.md) describes.

## License

Hoot is released under the [MIT License](LICENSE). The marks of Claude Code, Codex, OpenCode and Pi
in `src/renderer/assets/brand-icons` belong to Anthropic, OpenAI, the OpenCode authors and Earendil,
and are not covered by this license.
