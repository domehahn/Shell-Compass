# Contributing to Shell Compass

Bug reports, ideas and pull requests are welcome, in English or German.

## Report a bug

Open an [issue](https://github.com/domehahn/Shell-Compass/issues) and include:

- your system and the versions of Orca (`orca --version`) and your shell,
- what you did, what you expected and what happened instead,
- for the panel: the output of `orca plugin logs <plugin-key>`; `orca plugin list` shows the key.

Remove names, paths and other private details from terminal output and screenshots first.

## Change something

For anything larger than a fix, open an issue first, so nobody works on something that does not fit.

1. Fork the repository and create a branch.
2. Load your copy with `orca plugin dev load .`. Orca asks you to approve it, then picks up saved changes by itself.
   If you also have the released version installed, turn that one off meanwhile.
3. Make the change and add a test for it.
4. Run the tests for the parts you touched. The commands are in the [README](README.md#develop).
5. Open a pull request that says what changes for the person using it.

| Folder | Contents |
| --- | --- |
| `src/` | the panel and its worker, with their tests |
| `shell/` | the folder list for PowerShell and zsh |
| `tests/` | tests against real shells |

GitHub runs the shell tests on Windows and macOS. It cannot run `orca plugin test`, because that needs Orca, so please run
it yourself when you change `src/`.

## What to keep in mind

- **No dependencies.** The plugin runs with all rights of the person using it, so everything in it should be readable here.
- **Looking must be harmless.** Browsing a folder or repository must not start programs found in it or contact a server.
  Programs are started by their full path.
- **Names are only text.** Folders and branches can be called `$(something)`. Quote them, and add a test with an odd name.
- **Typing stays typing.** The folder list changes the line only after the person has chosen something.
- **Windows and macOS.** If you cannot try one of them, say so in the pull request.
- **Both READMEs.** Describe visible changes in `README.md` and `README.de.md`. If you speak only one of the languages,
  say so and the other will be added.

## License

By contributing you agree that your work is published under the [MIT license](LICENSE). Only submit work you may license
this way, and name the source of anything you did not write yourself.
