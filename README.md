<div align="center">
  <img src=".github/assets/icon.png" width="128" height="128" alt="Hoot">
  <h1>Hoot</h1>
  <p><strong>Run coding agents side by side, with Git worktrees and issues built in.</strong></p>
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
  <img alt="Hoot's window: a Claude Code session at work in an issue's worktree, with the issue open in a pane beside it; the sidebar lists the projects, their worktrees and the sessions in them, each with a light, and gathers the ones that wait under Needs you" src=".github/assets/screenshot-light.png">
</picture>

Hoot is a desktop app for working with coding agents: Claude Code, Codex, OpenCode, Antigravity CLI
and Pi. It runs as many of them as you like in one window, gives each task a Git worktree of its
own, shows which agent is waiting for you, and keeps the work as issues that you hand straight to
an agent.

> [!NOTE]
> Hoot is in early alpha: expect rough edges and changes between versions. Windows support is a
> preview.

## Features

- **Every agent in one window.** Sessions run in tabs and split panes, with a file tree and an
  editor beside them, and keep running in the background when you quit Hoot.
- **A worktree for every task.** Start a task in a Git worktree, on a branch and in a folder of its
  own, and agents work in parallel without getting in each other's way. When the task is done, pick
  an agent to merge the branch and delete the worktree.
- **See which agent needs you.** A light on every session shows whether its agent is working,
  waiting for your answer or done, and the sidebar gathers the sessions that need you.
- **Issues built in.** Keep the work as local issues with statuses, priorities, labels, sub-issues
  and dependencies, and send one to an agent, which starts on it in a worktree of its own. Agents
  read and update the issues themselves with `hoot`, a command modeled on `gh issue`.
- **Your agents, your models.** Hoot installs and updates the agents, and runs them on their own
  sign-ins or on your keys for model providers such as OpenRouter, DeepSeek and Kimi.
- **From another computer or your phone.** Hoot on one computer opens the projects and sessions of
  Hoot on another, and with the phone app for iOS and Android you check on your agents and answer
  them away from your desk. Paired devices connect directly, over your local network or a private
  one such as Tailscale.

## Download

Get the latest version from [Releases](https://github.com/Levix0501/hoot/releases).

| Platform                   | File                       |
| -------------------------- | -------------------------- |
| macOS 13+, Apple silicon   | `Hoot-<version>-arm64.dmg` |
| macOS 13+, Intel           | `Hoot-<version>-x64.dmg`   |
| Windows 10+, x64 (preview) | `Hoot-Setup-<version>.exe` |

- **macOS**: open the DMG and drag Hoot to Applications. Hoot is signed and notarized.
- **Windows**: the installer is not signed yet, so Microsoft Defender SmartScreen may warn you:
  click **More info**, then **Run anyway**. Windows blocks it while Smart App Control is on. Hoot
  needs Git on `PATH`, where Git for Windows puts it.

From then on Hoot updates itself: an **Update** button appears in the sidebar when a new version is
out. The phone app is not in the app stores yet: [CONTRIBUTING.md](CONTRIBUTING.md#phone-app)
explains how to build it, and Hoot itself, from source.

## Getting started

1. **Set up an agent.** In **Settings › Agents**, install the agents you want and turn on the ones
   to use, such as Claude Code on your Claude subscription, or make one that runs on a provider you
   add in **Settings › Providers**.
2. **Add a project.** Click **Add Project** in the sidebar and pick a folder.
3. **Start a session.** Point at the project, click `+` and pick an agent, which starts in the
   project's folder. To give a task a worktree of its own, choose **New Worktree…** from the
   project's `⋯` menu.
4. **Hand over an issue.** Click **New issue** and write down what to do, then click the paper
   plane on the issue and pick an agent: it starts in a new worktree with the issue as its first
   message.

For a question that needs no project, **New chat** starts an agent on its own.

> [!WARNING]
> YOLO mode is on by default: every session starts its agent with the option that lets it act
> without asking for approval, such as `--dangerously-skip-permissions` for Claude Code. Turn it
> off in **Settings › Agents** to have agents follow their own permission settings.

## Privacy

- Your projects, issues and settings stay on your computer, in `~/Library/Application Support/Hoot`
  on macOS and `%APPDATA%\Hoot` on Windows, with worktrees under `~/.hoot`. Hoot has no accounts and
  collects no telemetry.
- Hoot goes online only to look for new versions of itself and of your agents and download them,
  and to read the list of models from [models.dev](https://models.dev).
- Other devices reach Hoot only once you allow it and pair them. Their connections are encrypted
  and go straight from device to device, with no server in between.
- Hoot leaves your agents' own configuration files alone: its settings reach each session on the
  command line or in its environment.

## Contributing

Bug reports, ideas and pull requests are welcome: [open an issue](https://github.com/Levix0501/hoot/issues)
to report a bug or suggest a change. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build Hoot,
run its checks and send a change. Please report security vulnerabilities privately, as
[SECURITY.md](SECURITY.md) describes.

## License

Hoot is released under the [MIT License](LICENSE). The marks of the agents and model providers in
`src/renderer/assets` are their owners' trademarks and are not covered by this license.
