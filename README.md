# Shell Compass

[![Tests](https://github.com/domehahn/Shell-Compass/actions/workflows/test.yml/badge.svg)](https://github.com/domehahn/Shell-Compass/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/domehahn/Shell-Compass)](https://github.com/domehahn/Shell-Compass/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Orca 1.4.308+](https://img.shields.io/badge/Orca-1.4.308%2B-5b5bd6.svg)](https://www.onorca.dev)
![Windows and macOS](https://img.shields.io/badge/platform-Windows%20%7C%20macOS-lightgrey.svg)
![No dependencies](https://img.shields.io/badge/dependencies-none-brightgreen.svg)

**Always see where your shell is.** Shell Compass is a file explorer panel for [Orca](https://www.onorca.dev) that
follows the terminal you are working in, plus a list of folders to choose from while you type `cd`.

[Deutsche Anleitung](README.de.md)

```text
PS C:\> cd dev
<2/4>                                             <Compass(2/4)>
> cd backup                                            [Compass]
> cd dev                                               [Compass]
> cd 'Program Files'                                   [Compass]
> cd Windows                                           [Compass]
```

## Features

- **Follows `cd`:** the panel shows the new folder about half a second later.
- **Follows your tabs:** switch to another terminal or pane and the panel goes along.
- **Follows Claude Code:** in a terminal that runs Claude Code, the panel shows the session's folder.
- **Shows Git changes:** changed, new and conflicting files are coloured, and so are the folders around them.
- **Switches branches:** <kbd>b</kbd> on a repository lists its branches.
- **Shows what is not pushed or pulled:** `main ↑2 ↓1` means two commits to push and one to pull.
- **Opens new tabs:** <kbd>n</kbd> opens the chosen folder in a new terminal tab.
- **Stays out of the way:** browse freely; the panel moves only when the terminal or its folder changes.
- **Walks the folder tree for `cd`:** pick folders with the arrow keys, level by level. Optional, see below.

## Install the panel

You need Orca 1.4.308 or newer with plugins turned on (Settings → Plugins).

```sh
orca plugin install domehahn/Shell-Compass
```

Orca lists the access the plugin asks for and prints the command that approves it. Then open **Shell Compass** in the
right sidebar.

## Update

```sh
orca plugin update domehahn.shell-compass
```

When a new version needs more access, Orca first prints a command to approve it. Until you run that, the old version
keeps running. If you load the plugin from a local folder with `orca plugin dev load`, the panel stops instead and no
longer follows your terminal until you approve.

Managed shell suggestions update when you next open the panel after an approved plugin update. Manually sourced copies are still your responsibility.

## Use the panel

| Key or click | Effect |
| --- | --- |
| Click | choose a row; a folder opens or closes in place |
| Double click, <kbd>Enter</kbd> | go into a folder, open a file |
| <kbd>↓</kbd> <kbd>↑</kbd> <kbd>→</kbd> <kbd>←</kbd> | walk through the tree |
| <kbd>b</kbd> | on a Git repository: list the other branches |
| <kbd>n</kbd> | open the chosen folder in a new terminal tab |

Git repositories show their current branch. Behind it, ↑ counts the commits not yet pushed to its upstream
and ↓ those on the upstream not yet pulled. The counts are as of your last fetch: the panel never fetches by
itself. Hovering shows the details, also when the upstream no longer exists.

In the branch list, <kbd>↓</kbd> and <kbd>↑</kbd> choose and
<kbd>Enter</kbd> switches. <kbd>b</kbd> again or <kbd>Esc</kbd> closes the list, and the branch stays as it was. Git
refuses to switch when that would overwrite your changes; the panel then shows its message.

| Mark | Meaning |
| --- | --- |
| `M` | changed |
| `A` `R` | added, renamed |
| `U` | new, not known to Git yet |
| `!` | conflict |
| `•` | the folder contains changes |

Folders whose name starts with a dot are grey. The panel looks for changes every few seconds.

## Turn on folder suggestions

A plugin cannot draw inside a terminal, so the shell shows this list itself. No clone is required. Open **Shell Compass → Shell suggestions**, review the displayed profile, then click **Enable in profile** for your shell. Open a new terminal. It works outside Orca too. No files are downloaded: the approved plugin bundles the scripts. The panel detects zsh on macOS and standard installations of PowerShell 7 / Windows PowerShell 5.1 on Windows. A custom ZDOTDIR must be visible to the Orca host; nonstandard PowerShell installs can use the manual instructions below.

To remove it, close terminals using it, click **Remove from profile**, then remove the Orca plugin. Removing the plugin alone does not remove the integration. Modified profile blocks or bundles are not overwritten. If the panel reports a conflict, inspect the displayed profile and `~/.shell-compass-orca`. Existing UTF-8 profiles are supported; other encodings must be handled manually.

Remove any earlier manual source line before enabling managed setup to avoid duplicate hooks. Symlinked profile files are not changed.

Manual setup (optional, for developers with a local copy):

**PowerShell 7.2 or newer**: run this once with your own path, then open a new terminal:

```powershell
$null = New-Item -ItemType Directory -Force (Split-Path $PROFILE.CurrentUserAllHosts)
Add-Content $PROFILE.CurrentUserAllHosts "`n. 'C:\path\to\Shell-Compass\shell\shell-compass.ps1'"
```

**zsh**: add to `~/.zshrc`:

```sh
source ~/path/to/Shell-Compass/shell/shell-compass.zsh
```

Type `cd` and a space, then:

| Key | Effect |
| --- | --- |
| <kbd>↓</kbd> <kbd>↑</kbd> | choose a folder |
| <kbd>→</kbd> | go into the chosen folder and list what is in it |
| <kbd>←</kbd> | go back out, also above the folder you started in |
| <kbd>b</kbd> | with a Git repository chosen: list its other branches; again: back to the folders |
| <kbd>n</kbd> | with a folder chosen, in Orca: open it in a new tab; the line stays as it is |
| <kbd>Enter</kbd> | run the line as it stands |

Choosing a branch puts the whole command in the line, such as `cd app && git switch fix`. Without a choice,
<kbd>Enter</kbd> only goes to the folder and the branch stays as it is.

You can keep typing at any point to narrow the list. Until you choose something, <kbd>←</kbd> and <kbd>→</kbd> move the
cursor as always, and what you type is never changed.

Good to know:

- In PowerShell the list replaces the grey suggestions from your history. Add `-WithHistory` to the line in your profile to see both,
  for every command.
- The first start in PowerShell compiles the suggestions, which takes a few seconds. The result is kept in
  `%LOCALAPPDATA%\shell-compass`.
- Windows PowerShell 5.1 cannot show a list while you type. There, <kbd>Tab</kbd> opens a menu instead.

## How it works

| Question | Windows | macOS |
| --- | --- | --- |
| Which tab is in front? | Orca's command line tool | the same |
| Which folder? | newest prompt in the terminal's output | the shell's working directory (`ps`, `lsof`) |
| Claude Code | the session's log in `~/.claude` | the same |

While the panel is visible, the folder is checked twice a second. With several terminals in a workspace, the front tab
is checked about every 1.5 seconds, which costs roughly a third of one CPU core (measured on Windows). Nothing runs
while the panel is hidden.

## Security

The panel's worker runs with the rights of your user account. It

- opens no network connections of its own and has no dependencies; it never fetches, so ↑ and ↓ are as of your last fetch,
- starts only Orca's command line tool, Git and system programs, by their full path,
- turns off monitors, hooks and filters named in a repository's own settings when it looks for changes, so browsing a
  repository does not run its programs. Switching a branch runs them, just as `git switch` in a terminal does,
- shows files outside your workspaces in Explorer or Finder instead of opening them, so a double click never runs a
  program,
- ignores network paths in terminal output, so text in a terminal cannot make it contact a server,
- reads terminal output and Claude Code logs to find the folder, and neither stores nor sends them.

It may also open terminals, for <kbd>n</kbd>. All it types there is `cd` and the folder, quoted.

Suggested folder names are quoted, so a folder called `$(something)` is only ever a name.

## Limits

- **Windows:** the prompt has to start with the path, as it does by default. With Oh My Posh, Starship or your own
  `prompt` function the panel does not follow. Git Bash, WSL and network paths are not followed.
- **macOS:** PowerShell is not followed, nor is a second shell started inside the first. The parts that use the system
  are tested on macOS; the whole plugin has not been tried in Orca on a Mac yet.
- SSH terminals are not followed.
- On Windows, <kbd>n</kbd> always opens PowerShell, whatever your default shell is.
- With an editor tab in front, Orca reports the first terminal as active, so the panel can jump there. Files opened
  from the panel are not affected.

## Develop

```sh
orca plugin validate .
orca plugin test .                      # panel and worker
node tests/shell-assets.mjs              # bundled scripts match sources
node --test tests/shell-setup.test.mjs    # profile lifecycle
pwsh -NoProfile -File tests/cd-predictor.ps1
python3 tests/cd_zsh.py                 # needs zsh
node tests/macos.mjs                    # macOS only
```

Contributions are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License and credits

[MIT](LICENSE). The idea comes from [Folder Tree](https://github.com/BohdanChuprynka/orca-folder-tree) by Bohdan
Chuprynka; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Shell Compass is an independent project and is not
affiliated with Orca or Folder Tree.
